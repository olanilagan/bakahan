// Farm tracker — Cloudflare Worker + D1, behind Cloudflare Access.
//
// Security layers:
//   1. Cloudflare Access (dashboard) gates farm.bakahan.com with email one-time codes.
//   2. This Worker re-verifies the Access JWT on every request and fails closed.
//   3. The signed-in email must be an active member (table `members`). All admins are equal; the
//      FIRST_ADMIN_EMAIL secret only seeds the very first admin. Roles: admin > staff. Staff never receive
//      money data or price/cost fields.
//   4. Writes require a same-origin JSON request (CSRF), and every column is whitelisted.

import { notify, pushReady, validSub } from "./push.js";
import { addDays, byDate, dueReminder, occurrences } from "../public/repeat.js";

const ROLES = { staff: 1, admin: 2 };

// Column rules: t = text (max length), int, num, date, enum. `secret` columns are hidden
// from staff on read and ignored from them on write. `blank` is stored when the field is left empty,
// for columns the database won't accept as null.
const T = (max = 200) => ({ type: "text", max });
const DATE = { type: "date" };
const TIME = { type: "time" };
const INT = { type: "int" };
const NUM = { type: "num" };
const ENUM = (...values) => ({ type: "enum", values });

const RESOURCES = {
  pens: {
    read: "staff", write: "staff", del: "admin",
    required: ["name"],
    cols: { name: T(60), capacity: INT, feed: T(120), last_cleaned: DATE, notes: T(1000), archived: ENUM(0, 1) },
  },
  cattle: {
    read: "staff", write: "staff", del: "admin",
    required: ["tag"],
    cols: {
      tag: T(40), tag_color: T(30), vid: T(60), breed: T(60),
      sex: ENUM("bull", "steer", "heifer", "cow", "calf"),
      birth_date: DATE, acquired_on: DATE, source: T(120),
      buy_price: { ...NUM, secret: true },
      pen_id: INT, status: ENUM("active", "sick", "sold", "dead"), exit_date: DATE,
      sale_price: { ...NUM, secret: true },
      notes: T(2000), photo_id: INT,
    },
  },
  weights: {
    read: "staff", write: "staff", del: "admin",
    required: ["cattle_id", "date", "kg"],
    cols: { cattle_id: INT, date: DATE, kg: NUM, method: ENUM("scale", "tape", "estimate") },
  },
  health: {
    read: "staff", write: "staff", del: "admin",
    required: ["date", "kind"],
    cols: {
      cattle_id: INT, pen_id: INT, date: DATE,
      kind: ENUM("deworm", "vitamins", "vaccine", "treatment", "check", "other"),
      product: T(120), dose: T(60), notes: T(1000),
    },
  },
  feeds: {
    read: "staff", write: "staff", del: "admin",
    required: ["name"],
    cols: {
      name: T(80), category: ENUM("concentrate", "forage", "silage", "mineral", "medicine", "other"),
      unit: { ...T(20), blank: "kg" }, reorder_at: NUM, supplier: T(120), cost_per_unit: { ...NUM, secret: true },
      location: T(80), stored_on: DATE, expires_on: DATE, quality: T(60), notes: T(1000), archived: ENUM(0, 1),
    },
  },
  stock_moves: {
    read: "staff", write: "staff", del: "admin",
    required: ["feed_id", "date", "qty"],
    cols: { feed_id: INT, date: DATE, qty: NUM, pen_id: INT, notes: T(300) },
  },
  feed_scores: {
    read: "staff", write: "staff", del: "admin",
    required: ["date", "leftover_kg"],
    cols: { date: DATE, time: TIME, pen_id: INT, leftover_kg: NUM, fill_kg: NUM, notes: T(300) },
  },
  money: {
    read: "admin", write: "admin", del: "admin",
    required: ["date", "description", "category"],
    cols: {
      date: DATE, description: T(200), category: T(40), amount_in: { ...NUM, blank: 0 }, amount_out: { ...NUM, blank: 0 },
      via: ENUM("cash", "bank", "gcash", "other"), notes: T(1000),
    },
  },
  events: {
    read: "staff", write: "staff", del: "admin",
    required: ["date", "title"],
    cols: {
      date: DATE, end_date: DATE, time: TIME, title: T(120),
      kind: { ...ENUM("vet", "weigh", "planting", "harvest", "delivery", "payment", "other"), blank: "other" },
      repeat: ENUM("daily", "weekly", "biweekly", "monthly", "quarterly", "yearly"), repeat_until: DATE,
      remind_days: ENUM(0, 1, 2, 3, 5, 7, 14, 30), remind_time: TIME, remind_mode: ENUM("once", "again", "daily"), notes: T(1000),
    },
  },
  banners: {
    read: "staff", write: "admin", del: "admin",
    required: ["message"],
    cols: { message: T(500), level: { ...ENUM("info", "urgent"), blank: "info" }, show_until: DATE },
  },
};

export default {
  async fetch(request, env) {
    let res;
    try {
      const auth = await authenticate(request, env);
      if (!auth.ok) {
        res = json({ error: "unauthorised", detail: auth.reason }, 401);
      } else {
        const url = new URL(request.url);
        if (url.pathname.startsWith("/api/")) {
          const member = await memberFor(env, auth.email);
          if (!member) res = json({ error: "not_a_member", email: auth.email }, 403);
          else if (request.method !== "GET" && !sameOrigin(request, url)) res = json({ error: "bad_origin" }, 403);
          else res = await api(request, env, url, member);
        } else {
          res = await env.ASSETS.fetch(request);
        }
      }
    } catch (err) {
      if (err instanceof HttpError) res = json({ error: err.message }, err.status);
      else { console.error(err); res = json({ error: "server_error" }, 500); }
    }
    return withSecurityHeaders(res);
  },
  // Every 5 minutes (see triggers in wrangler.jsonc): sends calendar reminders that have come due.
  async scheduled(_event, env) {
    await sendReminders(env);
  },
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const can = (member, level) => ROLES[member.role] >= ROLES[level];

// ---------------------------------------------------------------- API
async function api(request, env, url, me) {
  const parts = url.pathname.split("/").filter(Boolean).slice(1); // after "api"
  const m = request.method;
  const db = env.DB;

  if (parts[0] === "me" && m === "GET") return json(me);
  if (parts[0] === "me" && m === "PUT") {
    // Anyone signed in can change their own display name, nothing else.
    const b = await body(request);
    const name = String(b.name || "").trim().slice(0, 60);
    await db.prepare("UPDATE members SET name = ? WHERE email = ?").bind(name, me.email).run();
    return json({ ...me, name });
  }

  if (parts[0] === "push") return pushApi(request, env, me, parts[1]);

  if (parts[0] === "summary" && m === "GET") return json(await summary(db, me));

  if (parts[0] === "members") {
    if (!can(me, "admin")) throw new HttpError(403, "forbidden");
    if (m === "GET") {
      const { results } = await db.prepare("SELECT email, name, role, active, created_at FROM members ORDER BY role, name").all();
      return json(results.map((r) => ({ ...r, self: r.email === me.email })));
    }
    if (m === "POST") {
      const b = await body(request);
      const email = String(b.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) throw new HttpError(400, "bad_email");
      const role = b.role;
      if (role !== "admin" && role !== "staff") throw new HttpError(400, "bad_role");
      if (email === me.email) throw new HttpError(400, "cant_change_self"); // stops an admin locking themselves out
      const name = String(b.name || "").trim().slice(0, 60);
      const active = b.active === 0 ? 0 : 1;
      await db.prepare(
        `INSERT INTO members (email, name, role, active) VALUES (?, ?, ?, ?)
         ON CONFLICT(email) DO UPDATE SET name = excluded.name, role = excluded.role, active = excluded.active`
      ).bind(email, name, role, active).run();
      return json({ ok: true });
    }
    throw new HttpError(405, "method_not_allowed");
  }

  if (parts[0] === "cattle" && parts[1] && m === "GET") return json(await cattleDetail(db, me, toId(parts[1])));

  if (parts[0] === "money" && parts[1] === "balances" && m === "GET") {
    if (!can(me, "admin")) throw new HttpError(403, "forbidden");
    const { results } = await db.prepare(
      "SELECT COALESCE(via, 'other') AS via, round(sum(amount_in) - sum(amount_out), 2) AS balance FROM money GROUP BY 1"
    ).all();
    return json(results);
  }

  // Move money between accounts (e.g. BPI to cash). Not income or spending; any bank fee is an expense.
  if (parts[0] === "money" && parts[1] === "transfer" && m === "POST") {
    if (!can(me, "admin")) throw new HttpError(403, "forbidden");
    const b = await body(request);
    const via = RESOURCES.money.cols.via;
    const date = coerce("date", DATE, b.date);
    const from = coerce("from", via, b.from);
    const to = coerce("to", via, b.to);
    const amount = coerce("amount", NUM, b.amount);
    const fee = coerce("fee", NUM, b.fee) || 0;
    const notes = coerce("notes", T(300), b.notes);
    if (!date || !from || !to || from === to || !(amount > 0) || fee < 0) throw new HttpError(400, "bad_transfer");
    const ins = "INSERT INTO money (date, description, category, amount_in, amount_out, via, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)";
    const desc = `Transfer ${from} to ${to}`;
    const stmts = [
      db.prepare(ins).bind(date, desc, "Transfer", 0, amount, from, notes, me.email),
      db.prepare(ins).bind(date, desc, "Transfer", amount, 0, to, notes, me.email),
    ];
    if (fee) stmts.push(db.prepare(ins).bind(date, "Transfer fee", "Bank fees", 0, fee, from, notes, me.email));
    await db.batch(stmts);
    return json({ ok: true }, 201);
  }

  if (parts[0] === "photos") return photosApi(request, env, url, me, parts);

  // First and latest photo of each animal, with the weight closest to each photo's date.
  if (parts[0] === "compare" && m === "GET") {
    const all = url.searchParams.get("status") === "all";
    const [cattle, photos, weights] = await db.batch([
      db.prepare(`SELECT c.id, c.tag, c.vid, c.status, p.name AS pen_name FROM cattle c LEFT JOIN pens p ON p.id = c.pen_id
        ${all ? "" : "WHERE c.status IN ('active','sick')"} ORDER BY c.tag COLLATE NOCASE`),
      db.prepare(`SELECT id, cattle_id, log_kind, log_id, caption, COALESCE(taken_on, substr(created_at, 1, 10)) AS taken_on, created_by
        FROM photos WHERE cattle_id IS NOT NULL ORDER BY taken_on, id`),
      db.prepare("SELECT id, cattle_id, date, kg FROM weights ORDER BY date, id"),
    ]);
    const out = [];
    for (const c of cattle.results) {
      const ps = photos.results.filter((p) => p.cattle_id === c.id);
      if (!ps.length) continue;
      const ws = weights.results.filter((w) => w.cattle_id === c.id);
      const at = (p) => ({ ...p, kg: weightFor(p, ws) });
      out.push({ ...c, count: ps.length, first: at(ps[0]), latest: ps.length > 1 ? at(ps[ps.length - 1]) : null });
    }
    const without = cattle.results.length - out.length;
    return json({ cattle: out, without });
  }

  const res = RESOURCES[parts[0]];
  if (!res) throw new HttpError(404, "not_found");
  const table = parts[0];
  const id = parts[1] ? toId(parts[1]) : null;

  if (m === "GET" && !id) {
    if (!can(me, res.read)) throw new HttpError(403, "forbidden");
    return json(await list(db, me, table, url));
  }
  if (m === "POST" && !id) {
    if (!can(me, res.write)) throw new HttpError(403, "forbidden");
    const input = await body(request);
    const row = clean(res, input, me, true);
    if (table === "events") checkEvent(row);
    if (table === "feed_scores") checkScore(row);
    if (table === "money" && !row.amount_in && !row.amount_out) throw new HttpError(400, "missing_amount");
    const cols = Object.keys(row);
    const r = await db.prepare(
      `INSERT INTO ${table} (${cols.join(", ")}, created_by) VALUES (${cols.map(() => "?").join(", ")}, ?)`
    ).bind(...cols.map((c) => row[c]), me.email).run();
    const out = { id: r.meta.last_row_id };
    if (table === "banners" && input.notify === true) {
      out.sent = await notify(env, { title: row.level === "urgent" ? "Urgent message" : "Farm message", body: row.message, url: "/#cattle" });
    }
    return json(out, 201);
  }
  if (m === "PUT" && id) {
    if (!can(me, res.write)) throw new HttpError(403, "forbidden");
    const row = clean(res, await body(request), me, false);
    if (table === "events") checkEvent(row);
    if (table === "feed_scores") checkScore(row);
    const cols = Object.keys(row);
    if (!cols.length) throw new HttpError(400, "nothing_to_update");
    const r = await db.prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
      .bind(...cols.map((c) => row[c]), id).run();
    if (!r.meta.changes) throw new HttpError(404, "not_found");
    return json({ ok: true });
  }
  if (m === "DELETE" && id) {
    if (!can(me, res.del)) throw new HttpError(403, "forbidden");
    if (table === "cattle") {
      await deletePhotos(env, "cattle_id = ? OR (log_kind = 'weight' AND log_id IN (SELECT id FROM weights WHERE cattle_id = ?)) OR (log_kind = 'health' AND log_id IN (SELECT id FROM health WHERE cattle_id = ?))", [id, id, id]);
      await db.batch([
        db.prepare("DELETE FROM weights WHERE cattle_id = ?").bind(id),
        db.prepare("DELETE FROM health WHERE cattle_id = ?").bind(id),
        db.prepare("DELETE FROM cattle WHERE id = ?").bind(id),
      ]);
    } else if (table === "feeds") {
      await db.batch([
        db.prepare("DELETE FROM stock_moves WHERE feed_id = ?").bind(id),
        db.prepare("DELETE FROM feeds WHERE id = ?").bind(id),
      ]);
    } else if (table === "pens") {
      const used = await db.prepare("SELECT count(*) n FROM cattle WHERE pen_id = ? AND status IN ('active','sick')").bind(id).first();
      if (used.n) throw new HttpError(409, "pen_not_empty");
      await db.batch([
        db.prepare("UPDATE cattle SET pen_id = NULL WHERE pen_id = ?").bind(id),
        db.prepare("UPDATE health SET pen_id = NULL WHERE pen_id = ?").bind(id),
        db.prepare("UPDATE stock_moves SET pen_id = NULL WHERE pen_id = ?").bind(id),
        db.prepare("UPDATE feed_scores SET pen_id = NULL WHERE pen_id = ?").bind(id),
        db.prepare("DELETE FROM pens WHERE id = ?").bind(id),
      ]);
    } else {
      if (table === "weights" || table === "health") {
        await deletePhotos(env, "log_kind = ? AND log_id = ?", [table === "weights" ? "weight" : "health", id]);
      }
      await db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id).run();
    }
    return json({ ok: true });
  }
  throw new HttpError(405, "method_not_allowed");
}

const BANNERS_NOW = `SELECT * FROM banners WHERE show_until IS NULL OR show_until >= date('now','+8 hours')
  ORDER BY level = 'urgent' DESC, id DESC`;

async function list(db, me, table, url) {
  const q = url.searchParams;
  let rows;
  if (table === "cattle") {
    ({ results: rows } = await db.prepare(
      `SELECT c.*, p.name AS pen_name,
         (SELECT kg FROM weights w WHERE w.cattle_id = c.id ORDER BY date DESC, id DESC LIMIT 1) AS last_kg,
         (SELECT date FROM weights w WHERE w.cattle_id = c.id ORDER BY date DESC, id DESC LIMIT 1) AS last_weighed,
         (SELECT kg FROM weights w WHERE w.cattle_id = c.id ORDER BY date ASC, id ASC LIMIT 1) AS first_kg,
         (SELECT date FROM weights w WHERE w.cattle_id = c.id ORDER BY date ASC, id ASC LIMIT 1) AS first_weighed
       FROM cattle c LEFT JOIN pens p ON p.id = c.pen_id
       ORDER BY CASE c.status WHEN 'sick' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, c.tag COLLATE NOCASE`
    ).all());
  } else if (table === "pens") {
    ({ results: rows } = await db.prepare(
      `SELECT p.*, (SELECT count(*) FROM cattle c WHERE c.pen_id = p.id AND c.status IN ('active','sick')) AS head
       FROM pens p ORDER BY p.archived, p.name COLLATE NOCASE`
    ).all());
  } else if (table === "feeds") {
    ({ results: rows } = await db.prepare(
      `SELECT f.*, COALESCE((SELECT sum(qty) FROM stock_moves s WHERE s.feed_id = f.id), 0) AS on_hand,
         (SELECT max(date) FROM stock_moves s WHERE s.feed_id = f.id AND qty > 0) AS last_received
       FROM feeds f ORDER BY f.archived, f.category, f.name COLLATE NOCASE`
    ).all());
  } else if (table === "stock_moves") {
    const feed = q.get("feed_id");
    const sql = `SELECT s.*, f.name AS feed_name, f.unit, p.name AS pen_name FROM stock_moves s
      JOIN feeds f ON f.id = s.feed_id LEFT JOIN pens p ON p.id = s.pen_id
      ${feed ? "WHERE s.feed_id = ?" : ""} ORDER BY s.date DESC, s.id DESC LIMIT 300`;
    ({ results: rows } = await (feed ? db.prepare(sql).bind(toId(feed)) : db.prepare(sql)).all());
  } else if (table === "feed_scores") {
    ({ results: rows } = await db.prepare(
      `SELECT s.*, p.name AS pen_name FROM feed_scores s LEFT JOIN pens p ON p.id = s.pen_id
       ORDER BY s.date DESC, COALESCE(s.time, '') DESC, s.id DESC LIMIT 300`
    ).all());
  } else if (table === "health") {
    ({ results: rows } = await db.prepare(
      `SELECT h.*, c.tag, p.name AS pen_name FROM health h LEFT JOIN cattle c ON c.id = h.cattle_id
       LEFT JOIN pens p ON p.id = h.pen_id ORDER BY h.date DESC, h.id DESC LIMIT 300`
    ).all());
  } else if (table === "weights") {
    ({ results: rows } = await db.prepare(
      `SELECT w.*, c.tag FROM weights w JOIN cattle c ON c.id = w.cattle_id ORDER BY w.date DESC, w.id DESC LIMIT 300`
    ).all());
  } else if (table === "money") {
    // Optional from/to dates (inclusive), or month=YYYY-MM.
    const month = q.get("month");
    const where = [], args = [];
    if (month && /^\d{4}-\d{2}$/.test(month)) { where.push("substr(date,1,7) = ?"); args.push(month); }
    const from = coerce("from", DATE, q.get("from")), to = coerce("to", DATE, q.get("to"));
    if (from) { where.push("date >= ?"); args.push(from); }
    if (to) { where.push("date <= ?"); args.push(to); }
    ({ results: rows } = await db.prepare(
      `SELECT * FROM money ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY date DESC, id DESC LIMIT 5000`
    ).bind(...args).all());
  } else if (table === "events") {
    // Optional from/to dates. Repeating events come back once; the app works out each date.
    const from = coerce("from", DATE, q.get("from")) || "0000-01-01", to = coerce("to", DATE, q.get("to")) || "9999-12-31";
    ({ results: rows } = await db.prepare("SELECT * FROM events WHERE date <= ? AND (repeat IS NOT NULL OR COALESCE(end_date, date) >= ?) ORDER BY date, id LIMIT 1000").bind(to, from).all());
  } else if (table === "banners") {
    ({ results: rows } = await db.prepare(BANNERS_NOW).all());
  }
  return rows.map((r) => redact(RESOURCES[table], r, me));
}

async function cattleDetail(db, me, id) {
  const animal = await db.prepare("SELECT c.*, p.name AS pen_name FROM cattle c LEFT JOIN pens p ON p.id = c.pen_id WHERE c.id = ?").bind(id).first();
  if (!animal) throw new HttpError(404, "not_found");
  const [w, h] = await db.batch([
    db.prepare("SELECT * FROM weights WHERE cattle_id = ? ORDER BY date DESC, id DESC").bind(id),
    db.prepare("SELECT * FROM health WHERE cattle_id = ? OR (cattle_id IS NULL AND pen_id = ?) ORDER BY date DESC, id DESC").bind(id, animal.pen_id),
  ]);
  return { animal: redact(RESOURCES.cattle, animal, me), weights: w.results, health: h.results };
}

async function summary(db, me) {
  const day = manilaNow().slice(0, 10), week = addDays(day, 7);
  const stmts = [
    db.prepare("SELECT status, count(*) n FROM cattle GROUP BY status"),
    db.prepare(`SELECT f.id, f.name, f.unit, f.reorder_at, COALESCE(sum(s.qty),0) on_hand FROM feeds f
      LEFT JOIN stock_moves s ON s.feed_id = f.id WHERE f.archived = 0 GROUP BY f.id
      HAVING f.reorder_at IS NOT NULL AND on_hand <= f.reorder_at`),
    db.prepare(`SELECT c.id, c.tag, (SELECT max(date) FROM weights w WHERE w.cattle_id = c.id) last_weighed
      FROM cattle c WHERE c.status IN ('active','sick') AND
      COALESCE((SELECT max(date) FROM weights w WHERE w.cattle_id = c.id), '0000') < date('now','+8 hours','-30 days')
      ORDER BY last_weighed LIMIT 50`),
    db.prepare("SELECT id, name, expires_on FROM feeds WHERE archived = 0 AND expires_on IS NOT NULL AND expires_on <= date('now','+8 hours','+14 days') ORDER BY expires_on"),
    db.prepare(`SELECT 'weight' kind, w.date, c.tag || ' · ' || printf('%g', w.kg) || ' kg' AS text, w.created_by FROM weights w JOIN cattle c ON c.id = w.cattle_id
      UNION ALL SELECT 'health', h.date, h.kind || COALESCE(' · ' || h.product, '') || COALESCE(' · ' || c.tag, ''), h.created_by FROM health h LEFT JOIN cattle c ON c.id = h.cattle_id
      UNION ALL SELECT 'stock', s.date, f.name || ' ' || (CASE WHEN s.qty > 0 THEN '+' ELSE '' END) || printf('%g', s.qty) || ' ' || f.unit, s.created_by FROM stock_moves s JOIN feeds f ON f.id = s.feed_id
      UNION ALL SELECT 'feed scoring', s.date, COALESCE(p.name || ' · ', '') || printf('%g', s.leftover_kg) || ' kg left', s.created_by FROM feed_scores s LEFT JOIN pens p ON p.id = s.pen_id
      ORDER BY 2 DESC LIMIT 15`),
    db.prepare(BANNERS_NOW),
    db.prepare("SELECT * FROM events WHERE date <= ? AND (repeat IS NOT NULL OR COALESCE(end_date, date) >= ?)").bind(week, day),
  ];
  if (can(me, "admin")) {
    stmts.push(db.prepare(`SELECT substr(date,1,7) month, sum(amount_in) money_in, sum(amount_out) money_out
      FROM money WHERE category != 'Transfer' GROUP BY month ORDER BY month DESC LIMIT 6`));
  }
  const [status, lowStock, dueWeigh, expiring, recent, banners, events, money] = await db.batch(stmts);
  const counts = Object.fromEntries(status.results.map((r) => [r.status, r.n]));
  return {
    head: (counts.active || 0) + (counts.sick || 0), counts,
    lowStock: lowStock.results, dueWeigh: dueWeigh.results, expiring: expiring.results,
    recent: recent.results, banners: banners.results, events: events.results.flatMap((e) => occurrences(e, day, week).slice(0, e.repeat === "daily" ? 1 : 10)).sort(byDate).slice(0, 20), money: money ? money.results : null,
  };
}

// ---------------------------------------------------------------- calendar reminders and notifications
function checkEvent(row) {
  if (row.end_date && row.date && row.end_date < row.date) throw new HttpError(400, "bad_end_date");
  if (row.repeat && row.repeat_until && row.date && row.repeat_until < row.date) throw new HttpError(400, "bad_repeat_until");
}

function checkScore(row) {
  if (row.leftover_kg < 0) throw new HttpError(400, "bad_leftover_kg");
  if (row.fill_kg != null && row.fill_kg <= 0) throw new HttpError(400, "bad_fill_kg");
  if (row.fill_kg != null && row.leftover_kg > row.fill_kg) throw new HttpError(400, "leftover_over_fill");
}

const clock = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

const manilaNow = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 16).replace("T", " ");

// One notification with everything that has come due since the last check.
async function sendReminders(env) {
  const now = manilaNow();
  const { results } = await env.DB.prepare("SELECT * FROM events WHERE remind_days IS NOT NULL AND (repeat IS NOT NULL OR date >= ?)")
    .bind(addDays(now.slice(0, 10), -1)).all();
  const lines = [];
  for (const ev of results) {
    const due = dueReminder(ev, now);
    if (!due) continue;
    // Skip a reminder whose time had already passed when the event was added.
    if (Date.parse(ev.created_at.replace(" ", "T") + "Z") + 8 * 3600000 > Date.parse(due.slot.replace(" ", "T") + "Z") + 60000) continue;
    // Marked before sending: a failed send is better than everyone getting it again every 5 minutes.
    const r = await env.DB.prepare("UPDATE events SET reminded = ? WHERE id = ? AND COALESCE(reminded, '') < ?").bind(due.slot, ev.id, due.slot).run();
    if (!r.meta.changes) continue;
    const when = due.days <= 0 ? "Today" : due.days === 1 ? "Tomorrow" : `In ${due.days} days`;
    lines.push(`${when}: ${ev.title}${ev.time ? ", " + clock(ev.time) : ""}`);
  }
  if (lines.length) await notify(env, { title: "Farm calendar", body: lines.slice(0, 10).join("\n"), url: "/#calendar" });
}

// Each person turns notifications on or off for the phone they are holding.
async function pushApi(request, env, me, action) {
  const m = request.method;
  if (action === "key" && m === "GET") return json({ key: pushReady(env) ? env.VAPID_PUBLIC_KEY : null });
  if (m !== "POST") throw new HttpError(405, "method_not_allowed");
  if (action === "test") {
    return json({ sent: await notify(env, { title: "Test from Bakahan", body: "Notifications are working on this phone.", url: "/#more" }, me.email) });
  }
  const b = await body(request);
  if (action === "subscribe") {
    const sub = { endpoint: String(b.endpoint || ""), p256dh: String(b.p256dh || ""), auth: String(b.auth || "") };
    if (!validSub(sub)) throw new HttpError(400, "bad_subscription");
    await env.DB.prepare(
      `INSERT INTO push_subs (endpoint, p256dh, auth, email) VALUES (?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, email = excluded.email`
    ).bind(sub.endpoint, sub.p256dh, sub.auth, me.email).run();
    return json({ ok: true });
  }
  if (action === "unsubscribe") {
    await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ? AND email = ?").bind(String(b.endpoint || ""), me.email).run();
    return json({ ok: true });
  }
  throw new HttpError(404, "not_found");
}

// ---------------------------------------------------------------- photos (private R2 bucket)
// The phone resizes each photo and re-encodes it as JPEG before upload, which also drops the
// location data cameras embed. The server checks type and size, and serves photos only through
// this Worker, so they are as private as the rest of the app.
const MAX_FULL = 4 * 1024 * 1024;
const MAX_THUMB = 400 * 1024;
const thumbKey = (key) => key.replace(/\.jpg$/, "_t.jpg");

async function photosApi(request, env, url, me, parts) {
  const db = env.DB;
  const m = request.method;
  const id = parts[1] ? toId(parts[1]) : null;

  if (m === "GET" && !id) {
    const cattle = url.searchParams.get("cattle_id");
    if (!cattle) throw new HttpError(400, "missing_cattle_id");
    const cid = toId(cattle);
    const { results } = await db.prepare(
      `SELECT id, cattle_id, log_kind, log_id, caption, taken_on, width, height, created_by, created_at FROM photos
       WHERE cattle_id = ? OR (log_kind = 'health' AND log_id IN (SELECT id FROM health WHERE cattle_id = ?))
       ORDER BY COALESCE(taken_on, substr(created_at, 1, 10)) DESC, id DESC`
    ).bind(cid, cid).all();
    return json(results);
  }

  if (m === "GET" && id) {
    const row = await db.prepare("SELECT r2_key FROM photos WHERE id = ?").bind(id).first();
    if (!row) throw new HttpError(404, "not_found");
    const obj = await env.PHOTOS.get(url.searchParams.get("size") === "thumb" ? thumbKey(row.r2_key) : row.r2_key);
    if (!obj) throw new HttpError(404, "not_found");
    return new Response(obj.body, {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" },
    });
  }

  if (m === "POST" && !id) {
    if (!can(me, "staff")) throw new HttpError(403, "forbidden");
    if (Number(request.headers.get("Content-Length") || 0) > MAX_FULL + MAX_THUMB + 64 * 1024) throw new HttpError(413, "too_large");
    if (!(request.headers.get("Content-Type") || "").startsWith("multipart/form-data")) throw new HttpError(415, "multipart_only");
    const form = await request.formData();
    const full = form.get("full"), thumb = form.get("thumb");
    if (!(full instanceof File) || !(thumb instanceof File)) throw new HttpError(400, "missing_photo");
    if (full.size > MAX_FULL || thumb.size > MAX_THUMB) throw new HttpError(413, "too_large");
    const [fullBytes, thumbBytes] = await Promise.all([full.arrayBuffer(), thumb.arrayBuffer()]);
    if (!isJpeg(fullBytes) || !isJpeg(thumbBytes)) throw new HttpError(415, "jpeg_only");

    let cattleId = form.get("cattle_id") ? toId(form.get("cattle_id")) : null;
    const logKind = form.get("log_kind") || null;
    const logId = form.get("log_id") ? toId(form.get("log_id")) : null;
    if (logKind && logKind !== "weight" && logKind !== "health") throw new HttpError(400, "bad_log_kind");
    if (!!logKind !== !!logId) throw new HttpError(400, "bad_log");
    if (logKind) {
      const log = await db.prepare(`SELECT cattle_id FROM ${logKind === "weight" ? "weights" : "health"} WHERE id = ?`).bind(logId).first();
      if (!log) throw new HttpError(404, "log_not_found");
      cattleId = log.cattle_id ?? cattleId;
    }
    if (cattleId) {
      const c = await db.prepare("SELECT id FROM cattle WHERE id = ?").bind(cattleId).first();
      if (!c) throw new HttpError(404, "cattle_not_found");
    }
    if (!cattleId && !logKind) throw new HttpError(400, "missing_cattle_id");
    const caption = coerce("caption", T(200), form.get("caption"));
    const takenOn = coerce("taken_on", DATE, form.get("taken_on"));
    const width = coerce("width", INT, form.get("width"));
    const height = coerce("height", INT, form.get("height"));

    const key = `p/${crypto.randomUUID()}.jpg`;
    const meta = { httpMetadata: { contentType: "image/jpeg" } };
    await Promise.all([env.PHOTOS.put(key, fullBytes, meta), env.PHOTOS.put(thumbKey(key), thumbBytes, meta)]);
    const r = await db.prepare(
      `INSERT INTO photos (r2_key, cattle_id, log_kind, log_id, caption, taken_on, bytes, width, height, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(key, cattleId, logKind, logId, caption, takenOn, full.size, width, height, me.email).run();
    const photoId = r.meta.last_row_id;
    if (cattleId) await db.prepare("UPDATE cattle SET photo_id = ? WHERE id = ? AND photo_id IS NULL").bind(photoId, cattleId).run();
    return json({ id: photoId }, 201);
  }

  if (m === "PUT" && id) {
    if (!can(me, "staff")) throw new HttpError(403, "forbidden");
    const b = await body(request);
    const r = await db.prepare("UPDATE photos SET caption = ?, taken_on = ? WHERE id = ?")
      .bind(coerce("caption", T(200), b.caption), coerce("taken_on", DATE, b.taken_on), id).run();
    if (!r.meta.changes) throw new HttpError(404, "not_found");
    return json({ ok: true });
  }

  if (m === "DELETE" && id) {
    if (!can(me, "admin")) throw new HttpError(403, "forbidden");
    await deletePhotos(env, "id = ?", [id]);
    return json({ ok: true });
  }
  throw new HttpError(405, "method_not_allowed");
}

// Removes matching photos from R2 and the database, and clears any main-photo links to them.
async function deletePhotos(env, where, binds) {
  const { results } = await env.DB.prepare(`SELECT id, r2_key FROM photos WHERE ${where}`).bind(...binds).all();
  if (!results.length) return;
  const keys = results.flatMap((p) => [p.r2_key, thumbKey(p.r2_key)]);
  for (let i = 0; i < keys.length; i += 1000) await env.PHOTOS.delete(keys.slice(i, i + 1000));
  const ids = results.map((p) => p.id);
  const marks = ids.map(() => "?").join(", ");
  await env.DB.batch([
    env.DB.prepare(`UPDATE cattle SET photo_id = NULL WHERE photo_id IN (${marks})`).bind(...ids),
    env.DB.prepare(`DELETE FROM photos WHERE id IN (${marks})`).bind(...ids),
  ]);
}

// The weighing a photo was attached to, or else the closest weighing within 14 days of it.
function weightFor(photo, weights) {
  if (photo.log_kind === "weight") {
    const w = weights.find((x) => x.id === photo.log_id);
    if (w) return { kg: w.kg, date: w.date };
  }
  let best = null, bestGap = 15;
  for (const w of weights) {
    const gap = Math.abs(Date.parse(w.date) - Date.parse(photo.taken_on)) / 86400000;
    if (gap < bestGap) { best = w; bestGap = gap; }
  }
  return best ? { kg: best.kg, date: best.date } : null;
}

function isJpeg(buf) {
  const b = new Uint8Array(buf, 0, Math.min(3, buf.byteLength));
  return b.length === 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

// ---------------------------------------------------------------- validation
function clean(res, input, me, creating) {
  if (!input || typeof input !== "object") throw new HttpError(400, "bad_body");
  const out = {};
  for (const [col, rule] of Object.entries(res.cols)) {
    if (!(col in input)) continue;
    if (rule.secret && !can(me, "admin")) continue;
    out[col] = coerce(col, rule, input[col]) ?? rule.blank ?? null;
  }
  for (const col of res.required) {
    const missing = out[col] == null || out[col] === "";
    if (missing && (creating || col in out)) throw new HttpError(400, `missing_${col}`);
  }
  return out;
}

function coerce(col, rule, v) {
  if (v === null || v === undefined || v === "") return null;
  switch (rule.type) {
    case "text": { const s = String(v).trim(); if (s.length > rule.max) throw new HttpError(400, `too_long_${col}`); return s || null; }
    case "int": { const n = Number(v); if (!Number.isSafeInteger(n)) throw new HttpError(400, `bad_${col}`); return n; }
    case "num": { const n = Number(v); if (!Number.isFinite(n) || Math.abs(n) > 1e10) throw new HttpError(400, `bad_${col}`); return Math.round(n * 100) / 100; }
    case "date": { const s = String(v); if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) throw new HttpError(400, `bad_${col}`); return s; }
    case "time": { const s = String(v).slice(0, 5); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw new HttpError(400, `bad_${col}`); return s; }
    case "enum": { const hit = rule.values.find((x) => String(x) === String(v)); if (hit === undefined) throw new HttpError(400, `bad_${col}`); return hit; }
  }
  throw new HttpError(400, `bad_${col}`);
}

function redact(res, row, me) {
  if (can(me, "admin") || !row) return row;
  const out = { ...row };
  for (const [col, rule] of Object.entries(res.cols)) if (rule.secret) delete out[col];
  return out;
}

function toId(s) {
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 1) throw new HttpError(400, "bad_id");
  return n;
}

async function body(request) {
  if (!(request.headers.get("Content-Type") || "").startsWith("application/json")) throw new HttpError(415, "json_only");
  const text = await request.text();
  if (text.length > 20000) throw new HttpError(413, "too_large");
  try { return JSON.parse(text); } catch { throw new HttpError(400, "bad_json"); }
}

function sameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  return origin === url.origin;
}

// ---------------------------------------------------------------- members
// The first admin is seeded from a secret only while the people list is empty. After that
// everyone, including that person, is an ordinary member managed on the People screen.
async function memberFor(env, email) {
  if (!email) return null;
  const first = String(env.FIRST_ADMIN_EMAIL || "").trim().toLowerCase();
  if (first && email === first) {
    await env.DB.prepare(
      "INSERT INTO members (email, name, role) SELECT ?, '', 'admin' WHERE NOT EXISTS (SELECT 1 FROM members)"
    ).bind(email).run();
  }
  const row = await env.DB.prepare("SELECT email, name, role FROM members WHERE email = ? AND active = 1").bind(email).first();
  return row || null;
}

// ---------------------------------------------------------------- Auth (Cloudflare Access JWT)
let jwksCache = { at: 0, keys: null };

async function authenticate(request, env) {
  if (env.DEV_ALLOW_NO_ACCESS === "1") {
    // Only for `wrangler dev` on this machine. Never set in production.
    const ip = request.headers.get("cf-connecting-ip") || "";
    const local = ip === "127.0.0.1" || ip === "::1" || ip === "";
    if (local && new URL(request.url).protocol === "http:") {
      return { ok: true, email: (request.headers.get("x-dev-email") || env.DEV_EMAIL || "").toLowerCase() };
    }
    return { ok: false, reason: "dev bypass only works on localhost" };
  }
  const team = String(env.ACCESS_TEAM_DOMAIN || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const aud = env.ACCESS_AUD || "";
  if (!team || !aud) return { ok: false, reason: "Access not configured" };

  const token = request.headers.get("Cf-Access-Jwt-Assertion") || cookie(request, "CF_Authorization");
  if (!token) return { ok: false, reason: "missing Access token" };
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed token" };
  let header, payload;
  try { header = JSON.parse(b64urlText(parts[0])); payload = JSON.parse(b64urlText(parts[1])); }
  catch { return { ok: false, reason: "malformed token" }; }

  const keys = await getKeys(team);
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk || header.alg !== "RS256") return { ok: false, reason: "unknown signing key" };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!valid) return { ok: false, reason: "bad signature" };

  const now = Math.floor(Date.now() / 1000);
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return { ok: false, reason: "wrong audience" };
  if (payload.iss !== `https://${team}`) return { ok: false, reason: "wrong issuer" };
  if (!payload.exp || payload.exp < now) return { ok: false, reason: "expired" };
  const email = String(payload.email || "").toLowerCase();
  if (!email) return { ok: false, reason: "no email" };
  return { ok: true, email };
}

async function getKeys(team) {
  if (jwksCache.keys && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
  const d = await r.json();
  jwksCache = { at: Date.now(), keys: d.keys || [] };
  return jwksCache.keys;
}

function cookie(request, name) {
  const c = request.headers.get("Cookie") || "";
  const m = c.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}
function b64urlBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
function b64urlText(s) { return new TextDecoder().decode(b64urlBytes(s)); }

// ---------------------------------------------------------------- helpers
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function withSecurityHeaders(res) {
  const h = new Headers(res.headers);
  h.set("Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; " +
    "font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Referrer-Policy", "no-referrer");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  h.set("Strict-Transport-Security", "max-age=31536000");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
