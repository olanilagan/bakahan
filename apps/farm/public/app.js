// Bakahan farm tracker — plain JS, no build step.
// All text that comes from the database goes through esc() or textContent.

import { addDays, byDate, occurrences } from "./repeat.js";

const $ = (sel, el = document) => el.querySelector(sel);
const view = $("#view");
const S = { me: null, pens: [], feeds: [], cattle: [] };

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const peso = (n) => n == null ? "" : new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 }).format(n);
const num = (n, d = 0) => n == null ? "" : Number(n).toLocaleString("en-PH", { maximumFractionDigits: d });
const fmtDate = (s) => s ? new Date(s + "T00:00:00").toLocaleDateString("en-PH", { day: "numeric", month: "short", year: "numeric" }) : "";
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const isAdmin = () => S.me && S.me.role === "admin";
const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : "";

const ERRORS = {
  pen_not_empty: "Move the cattle out of this pen first.",
  not_a_member: "Your email is not on the farm list yet. Ask an admin to add you.",
  forbidden: "You don't have access to that.",
  leftover_over_fill: "The leftover can't be more than the last fill.",
  cant_change_self: "You can't change your own role or access. Ask another admin.",
};

async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: {}, credentials: "same-origin" };
  if (opts.body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
  let r;
  try { r = await fetch("/api/" + path, init); }
  catch { throw new Error("Can't reach the farm app. Check your signal, or reload the page to sign in again."); }
  if (r.status === 401 || r.redirected || (r.headers.get("content-type") || "").includes("text/html")) {
    location.reload(); // Access session ended: reload to go through the sign-in page again
    throw new Error("Signing in again…");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const code = data.error || "error";
    throw new Error(ERRORS[code] || (code.startsWith("missing_") ? `Please fill in ${code.slice(8).replace(/_/g, " ")}.` : code.startsWith("bad_") ? `Check ${code.slice(4).replace(/_/g, " ")}.` : "Something went wrong. Try again."));
  }
  return data;
}

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2200);
}

// ---------------------------------------------------------------- forms
const SEX = [["", "—"], ["bull", "Bull"], ["steer", "Steer"], ["heifer", "Heifer"], ["cow", "Cow"], ["calf", "Calf"]];
const STATUS = [["active", "Active"], ["sick", "Sick"], ["sold", "Sold"], ["dead", "Dead"]];
const KIND = [["deworm", "Deworming"], ["vitamins", "Vitamins"], ["vaccine", "Vaccine"], ["treatment", "Treatment"], ["check", "Check-up"], ["other", "Other"]];
const FEEDCAT = [["concentrate", "Concentrate"], ["forage", "Forage / grass"], ["silage", "Silage"], ["mineral", "Mineral / salt"], ["medicine", "Medicine"], ["other", "Other"]];
const VIA = [["cash", "Cash"], ["bank", "BPI / bank"], ["gcash", "GCash"], ["other", "Others"]];
const MONEYCAT = ["Capital", "Interest", "Cattle purchase", "Cattle sale", "Feed", "Medicine", "Labor", "Infrastructure", "Equipment", "Gas", "Transportation", "Land Lease", "Utilities", "Bank fees", "Other", "Uncategorised"];
const VIANAME = { bank: "BPI / bank", cash: "Cash", gcash: "GCash", other: "Others" };

const EVENTKIND = [["vet", "Vet or treatment"], ["weigh", "Weighing"], ["planting", "Planting"], ["harvest", "Harvest"], ["delivery", "Delivery"], ["payment", "Payment due"], ["other", "Other"]];
const REPEAT = [["", "Doesn't repeat"], ["daily", "Every day"], ["weekly", "Every week"], ["biweekly", "Every 2 weeks"], ["monthly", "Every month"], ["quarterly", "Every 3 months"], ["yearly", "Every year"]];
const REMIND = [["", "No reminder"], [0, "On the day"], [1, "1 day before"], ...[2, 3, 5, 7, 14, 30].map((n) => [n, `${n} days before`])];
const REMINDMODE = [["once", "Just that one time"], ["again", "Again on the day itself"], ["daily", "Every day until then"]];

const penOpts = () => [["", "—"], ...S.pens.filter((p) => !p.archived).map((p) => [p.id, p.name])];
const cattleOpts = (blank = "—") => [["", blank], ...S.cattle.filter((c) => c.status === "active" || c.status === "sick").map((c) => [c.id, c.tag + (c.vid ? ` · ${c.vid}` : "")])];
const feedOpts = () => S.feeds.filter((f) => !f.archived).map((f) => [f.id, `${f.name} (${f.unit})`]);

function fieldHtml(f, v) {
  const id = "f_" + f.name;
  const val = v ?? f.value ?? "";
  const req = f.required ? "required" : "";
  let input;
  if (f.type === "select") {
    input = `<select id="${id}" name="${f.name}" ${req}>${f.options.map(([ov, ol]) =>
      `<option value="${esc(ov)}" ${String(ov) === String(val) ? "selected" : ""}>${esc(ol)}</option>`).join("")}</select>`;
  } else if (f.type === "textarea") {
    input = `<textarea id="${id}" name="${f.name}" ${req}>${esc(val)}</textarea>`;
  } else if (f.type === "photos") {
    input = `<input id="${id}" name="${f.name}" type="file" accept="image/*" multiple>`;
  } else {
    const extra = f.type === "number" ? `inputmode="decimal" step="${f.step || "any"}"` : "";
    const list = f.list ? `list="${id}_list"` : "";
    input = `<input id="${id}" name="${f.name}" type="${f.type || "text"}" value="${esc(val)}" ${extra} ${list} ${req}>` +
      (f.list ? `<datalist id="${id}_list">${f.list.map((o) => `<option value="${esc(o)}">`).join("")}</datalist>` : "");
  }
  return `<label class="f"><span>${esc(f.label)}${f.required ? " *" : ""}</span>${input}</label>`;
}

function openForm({ title, fields, values = {}, onSave, onDelete }) {
  const dlg = $("#dlg");
  $("#dlgTitle").textContent = title;
  const rows = [];
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f.half && fields[i + 1]?.half) { rows.push(`<div class="two">${fieldHtml(f, values[f.name])}${fieldHtml(fields[i + 1], values[fields[i + 1].name])}</div>`); i++; }
    else rows.push(fieldHtml(f, values[f.name]));
  }
  $("#dlgBody").innerHTML = rows.join("");
  $("#dlgErr").textContent = "";
  const del = $("#dlgDelete");
  del.hidden = !onDelete;
  del.onclick = async () => {
    if (!confirm("Delete this? It can't be undone.")) return;
    try { await onDelete(); dlg.close(); route(); } catch (e) { $("#dlgErr").textContent = e.message; }
  };
  $("#dlgCancel").onclick = () => dlg.close();
  $("#dlgForm").onsubmit = async (ev) => {
    ev.preventDefault();
    const data = {};
    for (const f of fields) {
      const el = $("#f_" + f.name);
      if (f.type === "photos") { data[f.name] = [...el.files]; continue; }
      let v = el.value.trim();
      if (f.type === "number") v = v === "" ? null : Number(v.replace(/,/g, ""));
      else if (v === "") v = null;
      data[f.name] = v;
    }
    const btn = $("#dlgSave"); btn.disabled = true;
    try { const done = await onSave(data); dlg.close(); toast(done?.toast || "Saved"); route(); }
    catch (e) { $("#dlgErr").textContent = e.message; }
    finally { btn.disabled = false; }
  };
  dlg.showModal();
  const first = $("#dlgBody input, #dlgBody select, #dlgBody textarea");
  if (first && matchMedia("(pointer: fine)").matches) first.focus();
}

// ---------------------------------------------------------------- form definitions
function cattleFields() {
  const f = [
    { name: "tag", label: "Ear tag / ID", required: true, half: true },
    { name: "tag_color", label: "Tag colour", half: true, list: ["Yellow", "Green", "Blue", "Red", "White", "Orange"] },
    { name: "vid", label: "Name or marking", half: true },
    { name: "breed", label: "Breed", half: true, list: ["Brahman", "Brahman cross", "Native", "Native cross", "Angus cross", "Simmental cross"] },
    { name: "sex", label: "Sex", type: "select", options: SEX, half: true },
    { name: "pen_id", label: "Pen", type: "select", options: penOpts(), half: true },
    { name: "birth_date", label: "Birth date (if known)", type: "date", half: true },
    { name: "acquired_on", label: "Date arrived", type: "date", half: true, value: today() },
    { name: "source", label: "Bought from" },
  ];
  if (isAdmin()) f.push({ name: "buy_price", label: "Buying price (₱)", type: "number" });
  f.push({ name: "status", label: "Status", type: "select", options: STATUS, half: true },
    { name: "exit_date", label: "Date sold / died", type: "date", half: true });
  if (isAdmin()) f.push({ name: "sale_price", label: "Selling price (₱)", type: "number" });
  f.push({ name: "notes", label: "Notes", type: "textarea" });
  return f;
}

const weightFields = (cattleId) => [
  { name: "cattle_id", label: "Animal", type: "select", options: cattleOpts("Choose…"), required: true, value: cattleId },
  { name: "date", label: "Date", type: "date", required: true, value: today(), half: true },
  { name: "kg", label: "Weight (kg)", type: "number", required: true, half: true },
  { name: "method", label: "How", type: "select", options: [["scale", "Scale"], ["tape", "Tape measure"], ["estimate", "Estimate"]] },
];

const healthFields = (cattleId, penId) => [
  { name: "cattle_id", label: "Animal (leave blank for a whole pen)", type: "select", options: cattleOpts(), value: cattleId },
  { name: "pen_id", label: "Pen", type: "select", options: penOpts(), value: penId },
  { name: "date", label: "Date", type: "date", required: true, value: today(), half: true },
  { name: "kind", label: "What", type: "select", options: KIND, required: true, half: true },
  { name: "product", label: "Product", half: true },
  { name: "dose", label: "Dose", half: true },
  { name: "notes", label: "Notes", type: "textarea" },
];

const moveFields = (sign, feedId) => [
  { name: "feed_id", label: "Feed", type: "select", options: feedOpts(), required: true, value: feedId },
  { name: "date", label: "Date", type: "date", required: true, value: today(), half: true },
  { name: "qty", label: sign > 0 ? "Quantity received" : "Quantity used", type: "number", required: true, half: true },
  ...(sign < 0 ? [{ name: "pen_id", label: "Fed to pen", type: "select", options: penOpts() }] : []),
  { name: "notes", label: "Notes" },
];

const nowTime = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit" }).format(new Date());
const scoreFields = (isNew) => [
  { name: "pen_id", label: "Pen", type: "select", options: penOpts() },
  { name: "leftover_kg", label: "Leftover feed (kg), 0 if empty", type: "number", required: true, half: true },
  { name: "fill_kg", label: "Last fill (kg), if known", type: "number", half: true },
  { name: "date", label: "Date", type: "date", required: true, value: today(), half: true },
  { name: "time", label: "Time", type: "time", value: isNew ? nowTime() : "", half: true },
  { name: "notes", label: "Notes" },
];

function feedFields() {
  const f = [
    { name: "name", label: "Name", required: true },
    { name: "category", label: "Type", type: "select", options: FEEDCAT, half: true },
    { name: "unit", label: "Unit", value: "kg", half: true, list: ["kg", "sack", "bale", "drum", "liter", "bottle", "piece"] },
    { name: "reorder_at", label: "Warn me when stock is at or below", type: "number", half: true },
    { name: "supplier", label: "Supplier", half: true },
  ];
  if (isAdmin()) f.push({ name: "cost_per_unit", label: "Cost per unit (₱)", type: "number" });
  f.push(
    { name: "location", label: "Stored where", half: true },
    { name: "quality", label: "Quality", half: true },
    { name: "stored_on", label: "Ensiled / stored on", type: "date", half: true },
    { name: "expires_on", label: "Use by", type: "date", half: true },
    { name: "archived", label: "Show in lists", type: "select", options: [[0, "Yes"], [1, "No, archived"]] },
    { name: "notes", label: "Notes", type: "textarea" },
  );
  return f;
}

const penFields = () => [
  { name: "name", label: "Pen name", required: true, half: true },
  { name: "capacity", label: "Capacity (head)", type: "number", step: 1, half: true },
  { name: "feed", label: "Usual ration" },
  { name: "last_cleaned", label: "Last cleaned", type: "date" },
  { name: "archived", label: "In use", type: "select", options: [[0, "Yes"], [1, "No, archived"]] },
  { name: "notes", label: "Notes", type: "textarea" },
];

const moneyFields = () => [
  { name: "date", label: "Date", type: "date", required: true, value: today(), half: true },
  { name: "via", label: "Paid via", type: "select", options: VIA, half: true },
  { name: "description", label: "Description", required: true },
  { name: "category", label: "Category", required: true, list: MONEYCAT },
  { name: "amount_in", label: "Money in (₱)", type: "number", half: true },
  { name: "amount_out", label: "Money out (₱)", type: "number", half: true },
  { name: "notes", label: "Notes", type: "textarea" },
];

const eventFields = (date) => [
  { name: "title", label: "What", required: true },
  { name: "date", label: "Date", type: "date", required: true, value: date || today(), half: true },
  { name: "time", label: "Time (optional)", type: "time", half: true },
  { name: "end_date", label: "Last day (if longer than one day)", type: "date" },
  { name: "kind", label: "Type", type: "select", options: EVENTKIND, value: "other" },
  { name: "repeat", label: "Repeats", type: "select", options: REPEAT, half: true },
  { name: "repeat_until", label: "Stop repeating after", type: "date", half: true },
  { name: "remind_days", label: "Remind everyone", type: "select", options: REMIND, half: true },
  { name: "remind_time", label: "Reminder time", type: "time", value: "07:00", half: true },
  { name: "remind_mode", label: "Remind how often", type: "select", options: REMINDMODE, value: "once" },
  { name: "notes", label: "Notes", type: "textarea" },
];

const bannerFields = (isNew) => [
  { name: "message", label: "Message", type: "textarea", required: true },
  { name: "level", label: "Type", type: "select", options: [["info", "Normal"], ["urgent", "Urgent"]], half: true },
  { name: "show_until", label: "Show until (optional)", type: "date", half: true },
  ...(isNew ? [{ name: "notify", label: "Send a notification too", type: "select", options: [["no", "No"], ["yes", "Yes, to every phone with notifications on"]] }] : []),
];
const phones = (n) => (n ? `sent to ${n} ${n === 1 ? "phone" : "phones"}` : "but no phones have notifications on yet");
const postBanner = () => openForm({
  title: "Post a message", fields: bannerFields(true),
  onSave: async ({ notify, ...d }) => {
    const { sent } = await api("banners", { method: "POST", body: { ...d, notify: notify === "yes" } });
    if (notify === "yes") return { toast: `Posted, ${phones(sent)}` };
  },
});

// Shortcuts used by several screens
const add = (table, fields, title, values) => openForm({ title, fields, values, onSave: (d) => api(table, { method: "POST", body: d }) });
const edit = (table, fields, title, row, canDelete = isAdmin()) => openForm({
  title, fields, values: row,
  onSave: (d) => api(`${table}/${row.id}`, { method: "PUT", body: d }),
  onDelete: canDelete ? () => api(`${table}/${row.id}`, { method: "DELETE" }) : null,
});
async function needLists(...names) {
  await Promise.all(names.map(async (n) => { S[n] = await api(n); }));
}
const PHOTO_FIELD = { name: "photos", label: "Photos (optional)", type: "photos" };
// Save a log entry, then upload any photos chosen in the form against it.
const addLog = (table, kind, fields, title) => openForm({
  title, fields: [...fields, PHOTO_FIELD],
  onSave: async ({ photos, ...d }) => {
    const { id } = await api(table, { method: "POST", body: d });
    await uploadPhotos(photos, { log_kind: kind, log_id: id, cattle_id: d.cattle_id, taken_on: d.date });
  },
});
const recordWeight = async (id) => { await needLists("cattle"); addLog("weights", "weight", weightFields(id), "Record weight"); };
const recordHealth = async (id, pen) => { await needLists("cattle", "pens"); addLog("health", "health", healthFields(id, pen), "Record treatment"); };
const editHealth = (h) => openForm({
  title: "Edit treatment", fields: [...healthFields(), { ...PHOTO_FIELD, label: "Add photos" }], values: h,
  onSave: async ({ photos, ...d }) => {
    await api(`health/${h.id}`, { method: "PUT", body: d });
    await uploadPhotos(photos, { log_kind: "health", log_id: h.id, cattle_id: d.cattle_id, taken_on: d.date });
  },
  onDelete: isAdmin() ? () => api(`health/${h.id}`, { method: "DELETE" }) : null,
});

// ---------------------------------------------------------------- photos
// Each photo is resized on the phone and re-encoded as JPEG (which also drops the GPS location
// cameras store), then uploaded as a full-size copy and a small thumbnail.
const photoUrl = (id, thumb) => `/api/photos/${id}${thumb ? "?size=thumb" : ""}`;

// Decode with an <img> first: Safari handles large and HEIC iPhone photos this way, and applies
// the camera's rotation. createImageBitmap is the fallback.
async function decode(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { src: img, width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    const bmp = await createImageBitmap(file);
    return { src: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close?.() };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
function encode(bmp, maxSide, quality) {
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp.src, 0, 0, c.width, c.height);
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok({ blob: b, w: c.width, h: c.height }) : bad(new Error("Couldn't read that photo."))), "image/jpeg", quality));
}
const fileDate = (f) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date(f.lastModified || Date.now()));

async function uploadPhotos(files, meta) {
  if (!files || !files.length) return;
  let done = 0;
  for (const file of files) {
    toast(`Preparing photo ${done + 1} of ${files.length}…`);
    let bmp;
    try { bmp = await decode(file); } catch { throw new Error(`Couldn't open ${file.name}. Try a JPEG or PNG photo.`); }
    const full = await encode(bmp, 1600, 0.82);
    const thumb = await encode(bmp, 400, 0.72);
    bmp.close?.();
    toast(`Uploading photo ${done + 1} of ${files.length}…`);
    const fd = new FormData();
    fd.append("full", full.blob, "photo.jpg");
    fd.append("thumb", thumb.blob, "thumb.jpg");
    fd.append("width", full.w); fd.append("height", full.h);
    for (const [k, v] of Object.entries(meta)) if (v != null && v !== "") fd.append(k, v);
    if (!meta.taken_on) fd.append("taken_on", fileDate(file));
    let r;
    try { r = await fetch("/api/photos", { method: "POST", body: fd, credentials: "same-origin" }); }
    catch { throw new Error(`Upload failed after ${done} photo(s). Check your signal and try again.`); }
    if (!r.ok) throw new Error(`Upload failed after ${done} photo(s) (${(await r.json().catch(() => ({}))).error || r.status}).`);
    done++;
  }
  toast(done === 1 ? "Photo saved" : `${done} photos saved`);
}

// iPhone Safari only reports the chosen photos if the file input is part of the page.
function pickPhotos(meta) {
  const input = document.createElement("input");
  input.type = "file"; input.accept = "image/*"; input.multiple = true;
  input.style.cssText = "position:fixed;left:-1000px;top:0;opacity:0";
  document.body.appendChild(input);
  input.addEventListener("change", async () => {
    const files = [...input.files];
    input.remove();
    if (!files.length) return;
    toast("Preparing photo…");
    try { await uploadPhotos(files, meta); } catch (e) { alert(e.message); }
    route();
  }, { once: true });
  input.click();
}

// Opens one photo; swipe, the arrow buttons or the arrow keys move through the rest of the list.
function showPhoto(list, id, { mainId, cattleId } = {}) {
  const dlg = $("#pv"), img = $("#pvImg");
  let at = list.findIndex((p) => String(p.id) === String(id));
  if (at < 0) return;
  const draw = (dir) => {
    const p = list[at];
    img.removeAttribute("src"); // don't leave the last photo up while this one loads
    img.src = photoUrl(p.id);
    img.alt = p.caption || "Photo";
    img.classList.remove("slide-next", "slide-prev");
    if (dir) { void img.offsetWidth; img.classList.add("slide-" + dir); }
    $("#pvInfo").textContent = [p.tag, p.caption, fmtDate(p.taken_on), (p.created_by || "").split("@")[0]].filter(Boolean).join(" · ");
    $("#pvNav").hidden = list.length < 2;
    $("#pvCount").textContent = `${at + 1} of ${list.length}`;
    $("#pvPrev").disabled = at === 0;
    $("#pvNext").disabled = at === list.length - 1;
    for (const near of [list[at + 1], list[at - 1]]) if (near) new Image().src = photoUrl(near.id); // so the next swipe is instant
    const main = $("#pvMain");
    main.hidden = !cattleId || p.id === mainId;
    main.onclick = async () => { await api(`cattle/${cattleId}`, { method: "PUT", body: { photo_id: p.id } }); dlg.close(); toast("Main photo set"); route(); };
    const del = $("#pvDel");
    del.hidden = !isAdmin();
    del.onclick = async () => {
      if (!confirm("Delete this photo?")) return;
      await api(`photos/${p.id}`, { method: "DELETE" }); dlg.close(); toast("Photo deleted"); route();
    };
  };
  const go = (dir) => {
    const to = at + (dir === "next" ? 1 : -1);
    if (to < 0 || to >= list.length) return;
    at = to; draw(dir);
  };
  swipe(dlg, go);
  $("#pvPrev").onclick = () => go("prev");
  $("#pvNext").onclick = () => go("next");
  dlg.onkeydown = (e) => { if (e.key === "ArrowRight") go("next"); if (e.key === "ArrowLeft") go("prev"); };
  $("#pvClose").onclick = () => dlg.close();
  draw();
  dlg.showModal();
}
const recordMove = async (sign, feedId) => {
  await needLists("feeds", "pens");
  if (!S.feeds.length) return toast("Add a feed first");
  openForm({
    title: sign > 0 ? "Feed received" : "Feed used", fields: moveFields(sign, feedId),
    onSave: (d) => {
      if (!d.qty) throw new Error("Enter a quantity.");
      return api("stock_moves", { method: "POST", body: { ...d, qty: Math.abs(d.qty) * sign } });
    },
  });
};

// ---------------------------------------------------------------- screens
// Messages from admins. Shown on Cattle, which is the first screen, and on More.
const bannersHtml = (list) => list.map((b) => `<div class="banner ${b.level === "urgent" ? "urgent" : ""}" ${isAdmin() ? `data-b="${b.id}"` : ""}>
  ${b.level === "urgent" ? "<b>Urgent</b>" : ""}<p>${esc(b.message)}</p>
  <span class="small">${esc((b.created_by || "").split("@")[0])}${b.show_until ? ` · until ${fmtDate(b.show_until)}` : ""}${isAdmin() ? " · tap to edit" : ""}</span></div>`).join("");
function bannerTap(e, list) {
  const id = e.target.closest("[data-b]")?.dataset.b;
  if (id) edit("banners", bannerFields(), "Edit message", list.find((b) => String(b.id) === id));
}

// One line for the top of the Cattle screen, about the animals on the farm
function herdText(cattle, now) {
  const here = cattle.filter((c) => c.status === "active" || c.status === "sick");
  if (!here.length) return "";
  const sick = here.filter((c) => c.status === "sick").length;
  const due = here.filter((c) => !c.last_weighed || daysBetween(c.last_weighed, now) > 30).length;
  return [`${here.length} on the farm`, sick ? `${sick} sick` : "", due ? `${due} not weighed in 30 days` : "all weighed in the last 30 days"].filter(Boolean).join(" · ");
}

function adg(c) {
  if (!c.first_kg || !c.last_kg || c.first_weighed === c.last_weighed) return null;
  const d = daysBetween(c.first_weighed, c.last_weighed);
  return d > 0 ? (c.last_kg - c.first_kg) / d : null;
}

// ---------------------------------------------------------------- before and now
// Side-by-side first and latest photo, with the weight nearest each photo and the gain between.
function pairHtml(a, b) {
  const side = (p, label) => p ? `<figure>
      <img src="${photoUrl(p.id)}" alt="${label} photo" loading="lazy" data-ph="${p.id}">
      <figcaption><b>${label}</b> · ${fmtDate(p.taken_on)}${p.kg ? ` · ${num(p.kg.kg, 1)} kg` : ""}</figcaption></figure>`
    : `<figure class="nophoto"><div>Add a newer photo to compare</div><figcaption><b>${label}</b></figcaption></figure>`;
  let gain = "";
  if (a && b) {
    const days = daysBetween(a.taken_on, b.taken_on);
    const parts = [`${days} day${days === 1 ? "" : "s"} apart`];
    if (a.kg && b.kg) {
      const d = b.kg.kg - a.kg.kg;
      const wd = daysBetween(a.kg.date, b.kg.date);
      parts.push(`${d >= 0 ? "+" : ""}${num(d, 1)} kg` + (wd > 0 ? ` (${num(d / wd, 2)} kg/day)` : ""));
    } else parts.push("no weighing near one of the photos");
    gain = `<p class="pair-gain">${parts.join(" · ")}</p>`;
  }
  return `<div class="pair">${side(a, "First")}${side(b, "Latest")}</div>${gain}`;
}

// Attach the nearest weighing (attached weighing first, else within 14 days) to a photo.
function withWeight(p, weights) {
  if (!p) return null;
  const d = p.taken_on || p.created_at?.slice(0, 10);
  let kg = null;
  if (p.log_kind === "weight") { const w = weights.find((x) => x.id === p.log_id); if (w) kg = { kg: w.kg, date: w.date }; }
  if (!kg) {
    let gap = 15;
    for (const w of weights) { const g = Math.abs(daysBetween(w.date, d)); if (g < gap) { gap = g; kg = { kg: w.kg, date: w.date }; } }
  }
  return { ...p, taken_on: d, kg };
}

async function compare(params) {
  const status = params.get("status") || "here";
  const { cattle, without } = await api("compare" + (status === "all" ? "?status=all" : ""));
  view.innerHTML = `
    <p><a href="#cattle">← Cattle</a></p>
    <div class="head"><h1>Before and now</h1>
      <select id="st"><option value="here">On the farm</option><option value="all">All, including sold</option></select></div>
    ${cattle.length ? cattle.map((c) => `<section class="card">
        <div class="head" style="margin-bottom:8px"><h2 style="margin:0"><a href="#cattle/${c.id}">${esc(c.tag)}</a>${c.vid ? ` <span class="muted">${esc(c.vid)}</span>` : ""}</h2>
          <span class="small muted">${[c.pen_name, c.count + " photo" + (c.count === 1 ? "" : "s"), c.status !== "active" ? cap(c.status) : ""].filter(Boolean).map(esc).join(" · ")}</span></div>
        ${pairHtml(c.first, c.latest)}</section>`).join("")
      : `<p class="empty">No photos yet. Open an animal and use "Add photos".</p>`}
    ${without ? `<p class="small muted">${without} animal${without === 1 ? " has" : "s have"} no photos yet.</p>` : ""}`;
  $("#st").value = status;
  $("#st").onchange = (e) => { location.hash = "compare" + (e.target.value === "all" ? "?status=all" : ""); };
  const shown = cattle.flatMap((c) => [c.first, c.latest].filter(Boolean).map((p) => ({ ...p, tag: c.tag })));
  view.onclick = (e) => {
    const ph = e.target.closest("[data-ph]")?.dataset.ph;
    if (ph) showPhoto(shown, ph);
  };
}

// How the Cattle screen is shown. Remembered on this phone only.
const pref = {
  get: (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window: just don't remember it */ } },
};
const SORTS = [["tag", "By tag"], ["heavy", "Heaviest first"], ["light", "Lightest first"], ["slow", "Slowest gain first"], ["due", "Longest since weighing"]];
const last = (v) => v ?? Infinity; // animals with nothing recorded go to the end
const SORTERS = {
  tag: () => 0, // already in tag order, sick animals first
  heavy: (a, b) => (b.last_kg || 0) - (a.last_kg || 0),
  light: (a, b) => (last(a.last_kg) === last(b.last_kg) ? 0 : last(a.last_kg) - last(b.last_kg)),
  slow: (a, b) => (last(adg(a)) === last(adg(b)) ? 0 : last(adg(a)) - last(adg(b))),
  due: (a, b) => (a.last_weighed || "").localeCompare(b.last_weighed || ""),
};
const onFarm = (c) => c.status === "active" || c.status === "sick";
const weighDue = (c) => onFarm(c) && (!c.last_weighed || daysBetween(c.last_weighed, today()) > 30);
const badge = (c) => c.status !== "active" ? `<span class="tag ${c.status}">${cap(c.status)}</span>` : weighDue(c) ? `<span class="tag warn">Weigh</span>` : "";

function tileHtml(c) {
  const g = adg(c);
  return `<li><a class="beast" href="#cattle/${c.id}">
    <span class="pic">${c.photo_id ? `<img src="${photoUrl(c.photo_id, true)}" alt="" loading="lazy">` : `<span class="nopic">No photo yet</span>`}${badge(c)}</span>
    <span class="cap"><b>${esc(c.tag)}</b>${c.vid ? ` <span class="muted">${esc(c.vid)}</span>` : ""}
      <span class="kg">${c.last_kg ? `${num(c.last_kg)} kg` : `<span class="muted">Not weighed</span>`}${g != null ? ` <span class="${g < 0 ? "out" : "in"}">${g > 0 ? "+" : ""}${num(g, 2)}/day</span>` : ""}</span>
      ${c.pen_name ? `<span class="muted where">${esc(c.pen_name)}</span>` : ""}</span></a></li>`;
}
function rowHtml(c) {
  const g = adg(c);
  return `<li><a class="row" href="#cattle/${c.id}">
    ${c.photo_id ? `<img class="thumb" src="${photoUrl(c.photo_id, true)}" alt="" loading="lazy" width="48" height="48">` : `<span class="thumb none"></span>`}
    <span class="main grow"><span class="title">${esc(c.tag)}</span>${c.vid ? ` <span class="muted">${esc(c.vid)}</span>` : ""}
      <span class="sub">${[c.tag_color, c.breed, cap(c.sex), c.pen_name].filter(Boolean).map(esc).join(" · ")}</span></span>
    <span class="right">${c.last_kg ? `<b>${num(c.last_kg)} kg</b>` : `<span class="muted small">no weight</span>`}
      <span class="sub">${g != null ? `${num(g, 2)} kg/day` : ""} ${badge(c)}</span></span></a></li>`;
}

async function cattleList(params) {
  const [banners] = await Promise.all([api("banners"), needLists("cattle", "pens")]);
  const status = params.get("status") || "here";
  let pen = params.get("pen") || "";
  let mode = pref.get("cattleView", "tiles");
  const herd = herdText(S.cattle, today());
  const usedPens = S.pens.filter((p) => !p.archived || String(p.id) === pen);
  view.innerHTML = `
    ${bannersHtml(banners)}
    <div class="head"><h1>Cattle</h1><button class="btn small" id="add">Add animal</button></div>
    ${herd ? `<p class="muted herd">${esc(herd)}</p>` : ""}
    <div class="actions"><button class="btn" id="weigh">Record weight</button><button class="btn ghost" id="treat">Record treatment</button></div>
    <div class="find"><input id="q" type="search" placeholder="Search tag, name, pen" aria-label="Search cattle">
      <span class="seg" role="group" aria-label="View"><button data-mode="tiles">Tiles</button><button data-mode="list">List</button></span></div>
    ${usedPens.length > 1 || pen ? `<div class="chips" id="pens" role="group" aria-label="Pen">
      ${[["", "All pens"], ...usedPens.map((p) => [String(p.id), p.name])].map(([k, l]) => `<button data-pen="${esc(k)}">${esc(l)}</button>`).join("")}</div>` : ""}
    <div class="filters">
      <select id="st" aria-label="Which cattle">
        <option value="here">On the farm</option><option value="sick">Sick</option>
        <option value="sold">Sold</option><option value="dead">Dead</option><option value="all">All</option>
      </select>
      <select id="sort" aria-label="Order">${SORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
    </div>
    <ul id="rows"></ul>
    <p class="center"><a href="#compare">Compare first and latest photos</a></p>`;
  $("#st").value = status;
  const sort = pref.get("cattleSort", "tag");
  $("#sort").value = Object.hasOwn(SORTERS, sort) ? sort : "tag";
  const draw = () => {
    const q = $("#q").value.trim().toLowerCase();
    const st = $("#st").value;
    const rows = S.cattle.filter((c) =>
      (st === "all" || (st === "here" ? onFarm(c) : c.status === st)) &&
      (!pen || String(c.pen_id) === pen) &&
      (!q || [c.tag, c.vid, c.breed, c.pen_name, c.tag_color].some((x) => (x || "").toLowerCase().includes(q))))
      .sort(SORTERS[$("#sort").value]);
    // Remember this order so the animal pages can swipe through the same list.
    const qs = new URLSearchParams([...(st === "here" ? [] : [["status", st]]), ...(pen ? [["pen", pen]] : [])]).toString();
    S.browse = { ids: rows.map((c) => c.id), back: "#cattle" + (qs ? "?" + qs : "") };
    for (const b of view.querySelectorAll("[data-pen]")) b.setAttribute("aria-pressed", b.dataset.pen === pen);
    for (const b of view.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed", b.dataset.mode === mode);
    $("#rows").className = !rows.length ? "list card" : mode === "tiles" ? "herdgrid" : "list card";
    $("#rows").innerHTML = rows.length ? rows.map(mode === "tiles" ? tileHtml : rowHtml).join("") : `<li class="empty">${S.cattle.length ? "No cattle match this." : "No cattle here yet."}</li>`;
  };
  $("#q").oninput = draw;
  $("#st").onchange = draw;
  $("#sort").onchange = (e) => { pref.set("cattleSort", e.target.value); draw(); };
  $("#add").onclick = () => add("cattle", cattleFields(), "Add animal");
  $("#weigh").onclick = () => recordWeight();
  $("#treat").onclick = () => recordHealth();
  view.onclick = (e) => {
    const p = e.target.closest("[data-pen]"), m = e.target.closest("[data-mode]");
    if (p) { pen = p.dataset.pen; return draw(); }
    if (m) { mode = m.dataset.mode; pref.set("cattleView", mode); return draw(); }
    bannerTap(e, banners);
  };
  draw();
}

// The list the animal pages swipe through: the last list shown, or everyone on the farm.
async function browseList(id) {
  if (S.browse?.ids.includes(Number(id))) return S.browse;
  await needLists("cattle");
  const ids = S.cattle.filter((c) => c.status === "active" || c.status === "sick").map((c) => c.id);
  S.browse = ids.includes(Number(id)) ? { ids, back: "#cattle" } : { ids: S.cattle.map((c) => c.id), back: "#cattle?status=all" };
  return S.browse;
}

function goAnimal(id, dir) {
  S.slide = dir;
  location.replace("#cattle/" + id); // replace, so Back goes to the list, not through every animal
}

// Calls go("next") or go("prev") on a sideways swipe, except on things that scroll sideways or take input.
function swipe(el, go) {
  let x0 = null, y0 = 0, t0 = 0;
  el.ontouchstart = (e) => {
    x0 = null;
    // Two fingers, or one finger on a zoomed-in page, means zooming or looking around
    if (e.touches.length !== 1 || (window.visualViewport?.scale || 1) > 1.05) return;
    if (e.target.closest(".scroll, .gallery, .mini, input, select, textarea, button")) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
  };
  el.ontouchend = (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - t0 > 800) return;
    go(dx < 0 ? "next" : "prev");
  };
}

// Swipe between animals anywhere on the page
function onSwipe(prev, next) {
  const go = (dir) => { const id = dir === "next" ? next : prev; if (id) goAnimal(id, dir); };
  swipe(view, go);
  document.onkeydown = (e) => {
    if (document.querySelector("dialog[open]") || e.target.closest("input, select, textarea")) return;
    if (e.key === "ArrowRight") go("next");
    if (e.key === "ArrowLeft") go("prev");
  };
}

async function cattleDetail(id) {
  const [{ animal: c, weights, health }, photos, list] = await Promise.all([api("cattle/" + id), api("photos?cattle_id=" + id), browseList(id), needLists("pens")]);
  const pos = list.ids.indexOf(c.id);
  const prevId = pos > 0 ? list.ids[pos - 1] : null;
  const nextId = pos >= 0 && pos < list.ids.length - 1 ? list.ids[pos + 1] : null;
  const tagOf = (x) => S.cattle.find((a) => a.id === x)?.tag || "";
  const byLog = (kind, logId) => photos.filter((p) => p.log_kind === kind && p.log_id === logId);
  // photos come newest first; options are indexes into that list
  const photoOpts = (sel) => photos.map((p, i) =>
    `<option value="${i}" ${i === sel ? "selected" : ""}>${esc(fmtDate(p.taken_on || p.created_at?.slice(0, 10)))}${p.caption ? " · " + esc(p.caption) : ""}</option>`).join("");
  const strip = (list) => list.length ? `<span class="mini">${list.map((p) =>
    `<img src="${photoUrl(p.id, true)}" alt="" loading="lazy" width="36" height="36" data-ph="${p.id}">`).join("")}</span>` : "";
  const w = [...weights].reverse(); // oldest first for gains
  const wRows = w.map((x, i) => {
    const prev = w[i - 1];
    const d = prev ? daysBetween(prev.date, x.date) : 0;
    const gain = prev && d > 0 ? (x.kg - prev.kg) / d : null;
    return { ...x, gain };
  }).reverse();
  const first = w[0], last = w[w.length - 1];
  const days = first && last ? daysBetween(first.date, last.date) : 0;
  const total = first && last && days > 0 ? (last.kg - first.kg) / days : null;
  const onFarm = c.acquired_on ? daysBetween(c.acquired_on, c.exit_date || today()) : null;

  view.innerHTML = `
    <div class="browse"><a href="${list.back}">← Cattle</a>
      ${pos >= 0 && list.ids.length > 1 ? `<span class="browse-nav">
        <button class="btn ghost small" id="prevA" ${prevId ? "" : "disabled"} aria-label="Previous animal">‹ ${esc(tagOf(prevId))}</button>
        <span class="muted small">${pos + 1} of ${list.ids.length}</span>
        <button class="btn ghost small" id="nextA" ${nextId ? "" : "disabled"} aria-label="Next animal">${esc(tagOf(nextId))} ›</button></span>` : ""}</div>
    <div class="head"><h1>${esc(c.tag)} ${c.vid ? `<span class="muted">${esc(c.vid)}</span>` : ""}</h1>
      ${c.status !== "active" ? `<span class="tag ${c.status}">${cap(c.status)}</span>` : ""}</div>
    ${c.photo_id ? `<img class="hero" src="${photoUrl(c.photo_id)}" alt="Photo of ${esc(c.tag)}" data-ph="${c.photo_id}">` : ""}
    <div class="actions">
      <button class="btn" id="w">Record weight</button>
      <button class="btn" id="h">Record treatment</button>
      <button class="btn ghost" id="p">Add photos</button>
      <button class="btn ghost" id="e">Edit details</button>
    </div>
    <div class="grid">
      <div class="stat"><b>${last ? num(last.kg) + " kg" : "—"}</b><span>latest weight${last ? ", " + fmtDate(last.date) : ""}</span></div>
      <div class="stat"><b>${total != null ? num(total, 2) : "—"}</b><span>kg/day since first weighing</span></div>
      <div class="stat"><b>${onFarm ?? "—"}</b><span>days on the farm</span></div>
    </div>
    <section class="card"><dl class="kv">
      ${[["Tag colour", c.tag_color], ["Breed", c.breed], ["Sex", cap(c.sex)], ["Pen", c.pen_name], ["Born", fmtDate(c.birth_date)],
        ["Arrived", fmtDate(c.acquired_on)], ["Bought from", c.source], ["Buying price", peso(c.buy_price)],
        ["Left the farm", fmtDate(c.exit_date)], ["Selling price", peso(c.sale_price)], ["Notes", c.notes]]
        .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("") || `<dt>No details yet</dt><dd></dd>`}
    </dl></section>
    <section class="card"><h2>Weights</h2>${wRows.length ? `<div class="scroll"><table>
      <tr><th>Date</th><th class="num">kg</th><th class="num">kg/day</th><th>How</th><th></th></tr>
      ${wRows.map((x) => `<tr><td>${fmtDate(x.date)}${strip(byLog("weight", x.id))}</td><td class="num">${num(x.kg, 1)}</td><td class="num">${x.gain != null ? num(x.gain, 2) : ""}</td><td>${esc(cap(x.method))}</td>
        <td class="num nowrap"><button class="btn ghost small" data-wph="${x.id}" data-date="${esc(x.date)}">+ Photo</button>
        ${isAdmin() ? `<button class="btn ghost small" data-delw="${x.id}">Delete</button>` : ""}</td></tr>`).join("")}
    </table></div>` : `<p class="muted">Not weighed yet.</p>`}</section>
    <section class="card"><h2>Health</h2>${health.length ? `<ul class="list">${health.map((h) =>
      `<li class="row" data-h="${h.id}"><span class="main"><span class="title">${esc(KIND.find(([k]) => k === h.kind)?.[1] || h.kind)}${h.product ? " · " + esc(h.product) : ""}</span>
      <div class="sub">${fmtDate(h.date)}${h.dose ? " · " + esc(h.dose) : ""}${h.cattle_id ? "" : " · whole pen"}${h.notes ? " · " + esc(h.notes) : ""}</div>${strip(byLog("health", h.id))}</span></li>`).join("")}</ul>` : `<p class="muted">No treatments recorded.</p>`}</section>
    ${photos.length > 1 ? `<section class="card"><h2>Before and now</h2>
      <div class="filters"><select id="cmpA">${photoOpts(photos.length - 1)}</select><select id="cmpB">${photoOpts(0)}</select></div>
      <div id="cmp"></div></section>` : ""}
    <section class="card"><h2>Photos</h2>${photos.length ? `<div class="gallery">${photos.map((p) =>
      `<figure><img src="${photoUrl(p.id, true)}" alt="${esc(p.caption || "")}" loading="lazy" data-ph="${p.id}">
        <figcaption>${fmtDate(p.taken_on)}${p.log_kind ? " · " + (p.log_kind === "weight" ? "weighing" : "treatment") : ""}</figcaption></figure>`).join("")}</div>`
      : `<p class="muted">No photos yet. Use "Add photos" to take one or choose from your gallery.</p>`}</section>`;

  $("#w").onclick = () => recordWeight(c.id);
  $("#h").onclick = () => recordHealth(c.id, c.pen_id);
  $("#e").onclick = () => edit("cattle", cattleFields(), "Edit " + c.tag, c);
  $("#p").onclick = () => pickPhotos({ cattle_id: c.id });
  if (photos.length > 1) {
    const drawCmp = () => {
      const a = withWeight(photos[$("#cmpA").value], weights), b = withWeight(photos[$("#cmpB").value], weights);
      const [x, y] = (a.taken_on || "") <= (b.taken_on || "") ? [a, b] : [b, a];
      $("#cmp").innerHTML = pairHtml(x, y);
    };
    $("#cmpA").onchange = drawCmp; $("#cmpB").onchange = drawCmp; drawCmp();
  }
  if ($("#prevA")) {
    $("#prevA").onclick = () => prevId && goAnimal(prevId, "prev");
    $("#nextA").onclick = () => nextId && goAnimal(nextId, "next");
  }
  onSwipe(prevId, nextId);
  if (S.slide) { view.classList.remove("slide-next", "slide-prev"); void view.offsetWidth; view.classList.add("slide-" + S.slide); S.slide = null; }
  view.onclick = async (e) => {
    const ph = e.target.closest("[data-ph]")?.dataset.ph;
    if (ph) { e.stopPropagation(); return showPhoto(photos, ph, { mainId: c.photo_id, cattleId: c.id }); }
    const wph = e.target.closest("[data-wph]");
    if (wph) return pickPhotos({ cattle_id: c.id, log_kind: "weight", log_id: wph.dataset.wph, taken_on: wph.dataset.date });
    const dw = e.target.closest("[data-delw]")?.dataset.delw;
    if (dw && confirm("Delete this weight?")) { await api("weights/" + dw, { method: "DELETE" }); route(); }
    const hid = e.target.closest("[data-h]")?.dataset.h;
    if (hid) { await needLists("cattle", "pens"); editHealth(health.find((x) => String(x.id) === hid)); }
  };
}

async function pens() {
  await needLists("pens", "cattle");
  const inPen = (p) => S.cattle.filter((c) => c.pen_id === p.id && onFarm(c));
  view.innerHTML = `
    <div class="head"><h1>Pens</h1><button class="btn small" id="add">Add pen</button></div>
    ${S.pens.length ? `<div class="pengrid">${S.pens.map((p) => {
      const here = inPen(p), pics = here.filter((c) => c.photo_id).slice(0, 5);
      const full = p.capacity ? Math.min(100, Math.round(p.head / p.capacity * 100)) : 0;
      return `<section class="card pen"><div class="head"><h2>${esc(p.name)}</h2>${p.archived ? `<span class="tag archived">Archived</span>` : ""}
          <span class="count"><b>${p.head}</b>${p.capacity ? ` of ${p.capacity}` : ""} head</span></div>
        ${p.capacity ? `<div class="fill ${p.head > p.capacity ? "over" : ""}"><i style="width:${full}%"></i></div>` : ""}
        ${pics.length ? `<div class="faces">${pics.map((c) => `<a href="#cattle/${c.id}" aria-label="${esc(c.tag)}"><img src="${photoUrl(c.photo_id, true)}" alt="" loading="lazy"></a>`).join("")}</div>` : ""}
        <p class="sub">${[p.feed, p.last_cleaned ? "Cleaned " + fmtDate(p.last_cleaned) : "Not cleaned yet"].filter(Boolean).map(esc).join(" · ")}</p>
        <div class="penbtns">${here.length ? `<a class="btn small" href="#cattle?pen=${p.id}">See cattle</a>` : ""}
          ${p.archived ? "" : `<button class="btn ghost small" data-clean="${p.id}">Cleaned today</button>`}
          <button class="btn ghost small" data-id="${p.id}">Edit</button></div></section>`;
    }).join("")}</div>` : `<p class="empty card">No pens yet. Add your first pen.</p>`}`;
  $("#add").onclick = () => add("pens", penFields(), "Add pen");
  view.onclick = async (e) => {
    const clean = e.target.closest("[data-clean]")?.dataset.clean;
    if (clean) { await api("pens/" + clean, { method: "PUT", body: { last_cleaned: today() } }); toast("Marked as cleaned"); return route(); }
    const id = e.target.closest("[data-id]")?.dataset.id;
    if (id) edit("pens", penFields(), "Edit pen", S.pens.find((p) => String(p.id) === id));
  };
}

const scoreRow = (s) => `<li class="row" data-score="${s.id}"><span class="main"><span class="title">${esc(s.pen_name || "No pen")}</span>
  <div class="sub">${[fmtDate(s.date), s.time && clock(s.time), s.notes, (s.created_by || "").split("@")[0]].filter(Boolean).map(esc).join(" · ")}</div></span>
  <span class="right"><b>${num(s.leftover_kg, 2)}</b> kg left${s.fill_kg ? `<div class="sub">${num(s.leftover_kg / s.fill_kg * 100, 1)}% of ${num(s.fill_kg, 2)} kg</div>` : ""}</span></li>`;

async function feeds() {
  const [scores] = await Promise.all([api("feed_scores"), needLists("feeds", "pens")]);
  const SHOWN = 10;
  view.innerHTML = `
    <div class="head"><h1>Feeds and silage</h1><button class="btn small" id="add">Add feed</button></div>
    <div class="actions">
      <button class="btn" id="used">Feed used</button><button class="btn ghost" id="recv">Feed received</button>
      <button class="btn ghost" id="score">Feed scoring</button>
    </div>
    <section class="card"><ul class="list">${S.feeds.length ? S.feeds.map((f) => {
      const low = f.reorder_at != null && f.on_hand <= f.reorder_at;
      const soon = f.expires_on && daysBetween(today(), f.expires_on) <= 14;
      return `<li class="row" data-id="${f.id}"><span class="main"><span class="title">${esc(f.name)}</span>
        <div class="sub">${[FEEDCAT.find(([k]) => k === f.category)?.[1], f.supplier, f.expires_on ? "use by " + fmtDate(f.expires_on) : ""].filter(Boolean).map(esc).join(" · ")}</div></span>
        <span class="right"><b>${num(f.on_hand, 1)}</b> ${esc(f.unit)}<div>${f.archived ? `<span class="tag archived">Archived</span>` : (low ? `<span class="tag low">Low</span> ` : "") + (soon ? `<span class="tag warn">Use soon</span>` : "")}</div></span></li>`;
    }).join("") : `<li class="empty">No feeds yet. Add what you keep in stock, like concentrate, rice bran, silage or minerals.</li>`}</ul></section>
    <section class="card"><h2>Feed scoring</h2><p class="small muted">Feed left over from the last fill. Tap an entry to change it.</p>
      <ul class="list" id="scores">${scores.length ? scores.slice(0, SHOWN).map(scoreRow).join("") : `<li class="empty">Nothing recorded yet. Weigh what's left before the next fill, then tap "Feed scoring".</li>`}</ul>
      ${scores.length > SHOWN ? `<button class="btn ghost small" id="moreScores">Show older entries</button>` : ""}</section>`;
  $("#add").onclick = () => add("feeds", feedFields(), "Add feed");
  $("#used").onclick = () => recordMove(-1);
  $("#recv").onclick = () => recordMove(1);
  $("#score").onclick = () => add("feed_scores", scoreFields(true), "Feed scoring");
  if ($("#moreScores")) $("#moreScores").onclick = (e) => { $("#scores").innerHTML = scores.map(scoreRow).join(""); e.target.remove(); };
  view.onclick = (e) => {
    const sc = e.target.closest("[data-score]")?.dataset.score;
    if (sc) return edit("feed_scores", scoreFields(), "Edit feed scoring", scores.find((s) => String(s.id) === sc));
    const id = e.target.closest("[data-id]")?.dataset.id;
    if (id) location.hash = "feeds/" + id;
  };
}

async function feedDetail(id) {
  await needLists("feeds");
  const f = S.feeds.find((x) => String(x.id) === String(id));
  if (!f) { view.innerHTML = `<p class="empty">Not found.</p>`; return; }
  const moves = await api("stock_moves?feed_id=" + f.id);
  view.innerHTML = `
    <p><a href="#feeds">← Feeds</a></p>
    <div class="head"><h1>${esc(f.name)}</h1></div>
    <div class="grid">
      <div class="stat"><b>${num(f.on_hand, 1)}</b><span>${esc(f.unit)} on hand</span></div>
      ${f.cost_per_unit != null ? `<div class="stat"><b>${peso(f.cost_per_unit)}</b><span>per ${esc(f.unit)}</span></div>` : ""}
    </div>
    <div class="actions">
      <button class="btn" id="used">Used</button><button class="btn ghost" id="recv">Received</button><button class="btn ghost" id="e">Edit details</button>
    </div>
    <section class="card"><h2>History</h2>${moves.length ? `<div class="scroll"><table>
      <tr><th>Date</th><th class="num">Qty</th><th>Pen</th><th>Notes</th><th>By</th><th></th></tr>
      ${moves.map((m) => `<tr><td>${fmtDate(m.date)}</td><td class="num ${m.qty > 0 ? "in" : "out"}">${m.qty > 0 ? "+" : ""}${num(m.qty, 1)}</td>
        <td>${esc(m.pen_name)}</td><td>${esc(m.notes)}</td><td class="small muted">${esc((m.created_by || "").split("@")[0])}</td>
        <td class="num">${isAdmin() ? `<button class="btn ghost small" data-del="${m.id}">Delete</button>` : ""}</td></tr>`).join("")}
    </table></div>` : `<p class="muted">No stock recorded yet. Use "Received" to enter what you have now.</p>`}</section>`;
  $("#used").onclick = () => recordMove(-1, f.id);
  $("#recv").onclick = () => recordMove(1, f.id);
  $("#e").onclick = () => edit("feeds", feedFields(), "Edit " + f.name, f);
  view.onclick = async (e) => {
    const d = e.target.closest("[data-del]")?.dataset.del;
    if (d && confirm("Delete this entry?")) { await api("stock_moves/" + d, { method: "DELETE" }); route(); }
  };
}

// Same day last month, or that month's last day when it is shorter.
function monthBefore(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 2, Math.min(d, last))).toISOString().slice(0, 10);
}

// Each category keeps its colour whatever the dates. The rest share one grey "Other" slice.
const CATCOLOR = {
  Infrastructure: "#257de0", Labor: "#f47230", Feed: "#00b894", Gas: "#f2a600",
  Medicine: "#ee7fac", "Land Lease": "#008a17", Equipment: "#6a4ce2", "Cattle purchase": "#ec4647",
};
const GREY = "#8d938c";
const catColor = (k) => (Object.hasOwn(CATCOLOR, k) ? CATCOLOR[k] : GREY);
const pct = (v, total) => { const p = v / total * 100; return p < 1 ? "<1%" : Math.round(p) + "%"; };

// cats: [[category, amount], ...], biggest first
function pieHtml(cats, total) {
  const slices = cats.filter(([k]) => catColor(k) !== GREY);
  const rest = cats.filter(([k]) => catColor(k) === GREY);
  if (rest.length) slices.push([rest.length === 1 ? rest[0][0] : "Other", rest.reduce((a, [, v]) => a + v, 0)]);
  let at = 0;
  const point = (t) => `${(Math.sin(t * 2 * Math.PI) * 98).toFixed(2)} ${(-Math.cos(t * 2 * Math.PI) * 98).toFixed(2)}`;
  const shapes = slices.map(([k, v]) => {
    const share = v / total, a = at, b = at += share;
    const label = `${k}: ${peso(v)}, ${pct(v, total)}`;
    const attrs = `fill="${catColor(k)}" data-slice="${esc(label)}"`;
    return (share > 0.9999 ? `<circle r="98" ${attrs}>` : `<path d="M0 0L${point(a)}A98 98 0 ${share > 0.5 ? 1 : 0} 1 ${point(b)}Z" ${attrs}>`)
      + `<title>${esc(label)}</title></${share > 0.9999 ? "circle" : "path"}>`;
  });
  return `<div class="pie"><svg viewBox="-100 -100 200 200" role="img" aria-label="Pie chart of spending by category. The table has the same figures.">${shapes.join("")}</svg>
    <p class="small muted" id="pieNote" aria-live="polite">Tap a slice for its amount</p></div>`;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const tidy = (s) => String(s ?? "").toLowerCase().replace(/(\d),(?=\d{3})/g, "$1").replace(/[₱#]/g, " ");

// Everything about an entry that can be searched, as one line of text
function moneyText(r) {
  const [y, m, d] = r.date.split("-").map(Number);
  const full = MONTHS[m - 1], short = full.slice(0, 3);
  const amounts = [r.amount_in, r.amount_out].filter(Boolean).map((v) => `${v} ${v.toFixed(2)}`);
  return tidy([r.description, r.category, VIANAME[r.via] || r.via, r.notes, ...amounts, r.date,
    `${short} ${d} ${y}`, `${full} ${d} ${y}`, `${d} ${short} ${y}`, `${d} ${full} ${y}`, `${m}/${d}/${y}`].join(" | "));
}

// Returns a test for one search. Every word must match. A number matches from its first digit, so 925
// finds 9,250 but not 1,925, and leading zeros don't matter. "dec 12" and "12/6" are read as dates.
function moneySearch(q) {
  const mon = MONTHS.map((x) => `${x}|${x.slice(0, 3)}`).join("|");
  const words = tidy(q).match(new RegExp(`(?:${mon})\\s+\\d{1,2}(?!\\d)|\\d{1,2}\\s+(?:${mon})(?![a-z])|\\S+`, "g")) || [];
  const tests = words.map((w) => {
    const safe = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, " ");
    if (/^\d[\d.]*$/.test(w)) return new RegExp(`(?:^|[^\\d.])0*${safe.replace(/^0+(?=\d)/, "")}`);
    if (/^\d{1,2}\/\d{1,2}(\/\d{4})?$/.test(w)) return new RegExp(`(?:^|\\D)0?${w.split("/").map((n) => Number(n)).join("\\/0?")}(?!\\d)`);
    if (/^[a-z]+ \d+$|^\d+ [a-z]+$/.test(w)) return new RegExp(`(?:^|[^a-z\\d])${safe.replace(/\b0+(?=\d)/, "")}(?!\\d)`);
    return { test: (t) => t.includes(w) };
  });
  return (text) => tests.every((t) => t.test(text));
}

const entryHtml = (r, withNotes) => `
  <li class="row" data-id="${r.id}"><span class="main"><span class="title">${esc(r.description)}</span>
    <div class="sub">${fmtDate(r.date)} · ${esc(r.category)}${r.via ? " · " + esc(VIANAME[r.via] || r.via) : ""}</div>
    ${withNotes && r.notes ? `<div class="sub">${esc(r.notes)}</div>` : ""}</span>
    <span class="right">${r.category === "Transfer" ? `<span class="muted">${r.amount_in ? "+" + peso(r.amount_in) : "−" + peso(r.amount_out)}</span>` :
      `${r.amount_in ? `<b class="in">+${peso(r.amount_in)}</b>` : ""}${r.amount_out ? `<b class="out">−${peso(r.amount_out)}</b>` : ""}`}</span></li>`;

async function money(params) {
  if (!isAdmin()) { view.innerHTML = `<p class="empty">Only admins can see money.</p>`; return; }
  const isDate = (s) => /^20\d{2}-\d{2}-\d{2}$/.test(s || "");
  const to = isDate(params.get("to")) ? params.get("to") : today();
  const from = isDate(params.get("from")) ? params.get("from") : monthBefore(to);
  const [rows, balances, { money: months }] = await Promise.all([api(`money?from=${from}&to=${to}`), api("money/balances"), api("summary")]);
  const real = rows.filter((r) => r.category !== "Transfer"); // transfers move money, they aren't in or out
  const tin = real.reduce((a, r) => a + (r.amount_in || 0), 0);
  const tout = real.reduce((a, r) => a + (r.amount_out || 0), 0);
  const byCat = {};
  for (const r of real) byCat[r.category] = (byCat[r.category] || 0) + (r.amount_out || 0);
  const cats = Object.entries(byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const spent = cats.reduce((a, [, v]) => a + v, 0);
  const total = balances.reduce((a, b) => a + b.balance, 0);
  view.innerHTML = `
    <div class="head"><h1>Money</h1><span><button class="btn ghost small" id="xfer">Transfer</button> <button class="btn small" id="add">Add entry</button></span></div>
    <div class="filters"><input type="search" id="q" placeholder="Search all entries" aria-label="Search all entries by item, notes, receipt number, date or amount" value="${esc(params.get("q") || "")}" autocomplete="off" enterkeyhint="search"></div>
    <div id="browse"><section class="card"><h2>Balances now</h2><table>${balances.map((b) =>
      `<tr><td>${esc(VIANAME[b.via] || b.via)}</td><td class="num">${peso(b.balance)}</td></tr>`).join("")}
      <tr><th>Total</th><th class="num">${peso(total)}</th></tr></table></section>
    <form class="range" id="range">
      <label class="f"><span>From</span><input type="date" id="from" value="${esc(from)}" required></label>
      <label class="f"><span>To</span><input type="date" id="to" value="${esc(to)}" required></label>
      <button class="btn">Show</button>
    </form>
    <div class="grid">
      <div class="stat"><b class="in">${peso(tin)}</b><span>money in</span></div>
      <div class="stat"><b class="out">${peso(tout)}</b><span>money out</span></div>
      <div class="stat"><b>${peso(tin - tout)}</b><span>net</span></div>
    </div>
    ${cats.length ? `<section class="card"><h2>Spending by category</h2><div class="spend">${pieHtml(cats, spent)}<table>${cats
      .map(([k, v]) => `<tr><td><i class="dot" style="background:${catColor(k)}"></i>${esc(k)}</td><td class="num">${peso(v)}</td><td class="num muted">${pct(v, spent)}</td></tr>`).join("")}</table></div></section>` : ""}
    <section class="card"><h2>Entries</h2>${rows.length ? `<ul class="list">${rows.map((r) => entryHtml(r)).join("")}</ul>`
      : `<p class="muted">Nothing between these dates.</p>`}</section>
    ${months?.length ? `<section class="card"><h2>By month</h2><div class="scroll"><table><tr><th>Month</th><th class="num">In</th><th class="num">Out</th><th class="num">Net</th></tr>${months.map((m) =>
      `<tr><td>${esc(m.month)}</td><td class="num in">${peso(m.money_in)}</td><td class="num out">${peso(m.money_out)}</td><td class="num">${peso(m.money_in - m.money_out)}</td></tr>`).join("")}</table></div></section>` : ""}</div>
    <section class="card" id="found" hidden></section>`;
  let all = null; // every entry, fetched on the first search
  const search = async () => {
    const q = $("#q").value.trim();
    // Kept in the address so the search is still there after editing an entry
    const p = new URLSearchParams(location.hash.split("?")[1] || "");
    if (q) p.set("q", q); else p.delete("q");
    history.replaceState(null, "", "#money" + (String(p) ? "?" + p : ""));
    $("#browse").hidden = !!q;
    $("#found").hidden = !q;
    if (!q) return;
    if (!all) {
      $("#found").innerHTML = `<p class="muted">Searching…</p>`;
      try { all = (await api("money")).map((r) => ({ ...r, text: moneyText(r) })); }
      catch (e) { if ($("#found")) $("#found").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
      return $("#q") && search(); // the box may have changed while loading
    }
    const match = moneySearch(q);
    const hits = all.filter((r) => match(r.text));
    const sum = (k) => hits.reduce((a, r) => a + (r.category === "Transfer" ? 0 : r[k] || 0), 0);
    const totals = [["amount_out", "out"], ["amount_in", "in"]].filter(([k]) => sum(k)).map(([k, l]) => `${peso(sum(k))} ${l}`).join(", ");
    $("#found").innerHTML = hits.length ? `<h2>${hits.length} ${hits.length === 1 ? "entry" : "entries"}, all dates</h2>
      ${totals ? `<p class="muted">${totals}</p>` : ""}
      <ul class="list">${hits.slice(0, 200).map((r) => entryHtml(r, true)).join("")}</ul>
      ${hits.length > 200 ? `<p class="muted">Showing the newest 200. Add another word to narrow it down.</p>` : ""}`
      : `<p class="muted">Nothing found. Try fewer words, or just the receipt number or amount.</p>`;
  };
  $("#q").oninput = search;
  if ($("#q").value) search();
  $("#range").onsubmit = (e) => {
    e.preventDefault();
    const [a, b] = [$("#from").value, $("#to").value].sort(); // works whichever way round they were picked
    location.hash = `money?from=${a}&to=${b}`;
  };
  $("#add").onclick = () => add("money", moneyFields(), "Add money entry");
  $("#xfer").onclick = () => openForm({
    title: "Transfer between accounts",
    fields: [
      { name: "date", label: "Date", type: "date", required: true, value: today() },
      { name: "from", label: "From", type: "select", options: VIA, value: "bank", half: true },
      { name: "to", label: "To", type: "select", options: VIA, value: "cash", half: true },
      { name: "amount", label: "Amount received (₱)", type: "number", required: true, half: true },
      { name: "fee", label: "Bank fee (₱)", type: "number", half: true },
      { name: "notes", label: "Notes" },
    ],
    onSave: (d) => api("money/transfer", { method: "POST", body: d }),
  });
  view.onclick = (e) => {
    const slice = e.target.closest("[data-slice]");
    if (slice) { $("#pieNote").textContent = slice.dataset.slice; return; }
    const id = e.target.closest("[data-id]")?.dataset.id;
    if (id) edit("money", moneyFields(), "Edit entry", (all || rows).find((r) => String(r.id) === id));
  };
}

// ---------------------------------------------------------------- calendar
const clock = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
// A repeating entry is edited as a whole, from its first date.
const editEvent = (ev) => edit("events", eventFields(), ev.repeat ? "Edit all dates of this entry" : "Edit date", { ...ev, ...ev.series });
const remindText = (ev) => [ev.repeat ? REPEAT.find(([k]) => k === ev.repeat)?.[1] : "",
  ev.remind_days == null ? "" : `Reminder ${REMIND.find(([k]) => k === ev.remind_days)?.[1].toLowerCase()} at ${clock(ev.remind_time || "07:00")}`
    + (ev.remind_days > 0 && ev.remind_mode === "again" ? " and on the day" : ev.remind_days > 0 && ev.remind_mode === "daily" ? ", then every day" : "")].filter(Boolean).join(" · ");
const eventHtml = (ev) => `
  <li class="row" data-ev="${ev.id}"><span class="main"><span class="title">${esc(ev.title)}</span>
    <div class="sub">${fmtDate(ev.date)}${ev.end_date && ev.end_date !== ev.date ? ` to ${fmtDate(ev.end_date)}` : ""}${ev.time ? `, ${clock(ev.time)}` : ""}</div>
    ${remindText(ev) ? `<div class="sub">${esc(remindText(ev))}</div>` : ""}
    ${ev.notes ? `<div class="sub">${esc(ev.notes)}</div>` : ""}</span>
    ${ev.kind !== "other" ? `<span class="tag">${esc(EVENTKIND.find(([k]) => k === ev.kind)?.[1] || ev.kind)}</span>` : ""}</li>`;

const shiftMonth = (ym, n) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
// The days to draw for a month: whole weeks, Sunday to Saturday.
function monthDays(ym) {
  const first = ym + "-01", last = addDays(shiftMonth(ym, 1) + "-01", -1);
  const days = [];
  for (let d = addDays(first, -new Date(first).getUTCDay()); d <= last || days.length % 7; d = addDays(d, 1)) days.push(d);
  return days;
}
const onDay = (events, d) => events.filter((ev) => ev.date <= d && (ev.end_date || ev.date) >= d);

async function calendar(params) {
  const now = today();
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get("m") || "") ? params.get("m") : now.slice(0, 7);
  const days = monthDays(ym);
  const span = [days[0], days[days.length - 1]];
  const events = (await api(`events?from=${span[0]}&to=${span[1]}`)).flatMap((ev) => occurrences(ev, ...span)).sort(byDate);
  const inMonth = events.filter((ev) => ev.date.slice(0, 7) <= ym && (ev.end_date || ev.date).slice(0, 7) >= ym);
  let picked = params.get("d") || null;
  const name = new Date(ym + "-01T00:00:00").toLocaleDateString("en-PH", { month: "long", year: "numeric" });
  view.innerHTML = `
    <div class="head"><h1>Calendar</h1><button class="btn small" id="addev">Add date</button></div>
    <section class="card">
      <div class="browse"><button class="btn ghost small" id="prevm" aria-label="Previous month">‹</button>
        <h2 class="month">${esc(name)}</h2><button class="btn ghost small" id="nextm" aria-label="Next month">›</button></div>
      <div class="cal">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<span class="dow">${d}</span>`).join("")}
        ${days.map((d) => { const n = onDay(events, d).length; return `<button type="button" data-d="${d}" class="${d.slice(0, 7) === ym ? "" : "off"} ${d === now ? "now" : ""}"
          aria-label="${fmtDate(d)}${n ? `, ${n} ${n === 1 ? "entry" : "entries"}` : ""}">${Number(d.slice(8))}<i>${n ? "•".repeat(Math.min(n, 3)) : ""}</i></button>`; }).join("")}</div>
    </section>
    <section class="card" id="dayList"></section>`;
  const draw = () => {
    for (const b of view.querySelectorAll("[data-d]")) b.setAttribute("aria-pressed", b.dataset.d === picked);
    const list = picked ? onDay(events, picked) : inMonth;
    $("#dayList").innerHTML = `<h2>${picked ? fmtDate(picked) : "This month"}</h2>${list.length ? `<ul class="list">${list.map(eventHtml).join("")}</ul>`
      : `<p class="muted">Nothing ${picked ? "on this day" : "this month"} yet.</p>`}`;
  };
  draw();
  $("#prevm").onclick = () => { location.hash = "calendar?m=" + shiftMonth(ym, -1); };
  $("#nextm").onclick = () => { location.hash = "calendar?m=" + shiftMonth(ym, 1); };
  $("#addev").onclick = () => add("events", eventFields(picked || (ym === now.slice(0, 7) ? now : ym + "-01")), "Add date");
  view.onclick = (e) => {
    const d = e.target.closest("[data-d]")?.dataset.d;
    if (d) {
      picked = picked === d ? null : d; // tap again to go back to the whole month
      history.replaceState(null, "", `#calendar?m=${ym}${picked ? "&d=" + picked : ""}`); // still there after saving
      return draw();
    }
    const id = e.target.closest("[data-ev]")?.dataset.ev;
    if (id) editEvent(events.find((x) => String(x.id) === id));
  };
}

// ---------------------------------------------------------------- notifications
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const pushSub = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;
const saveSub = (sub) => { const { endpoint, keys } = sub.toJSON(); return api("push/subscribe", { method: "POST", body: { endpoint, ...keys } }); };

async function drawPush(note = "") {
  const box = $("#push");
  if (!box) return;
  if (!canPush()) {
    box.innerHTML = isIphone()
      ? `<p>To get notifications on an iPhone, the app has to be on your Home Screen:</p>
        <ol><li>Open farm.bakahan.com in Safari. If there is already a Bakahan icon on your Home Screen, delete it first.</li>
        <li>Tap Share, then Add to Home Screen.</li><li>Open Bakahan from the new icon and sign in.</li><li>Come back to More and turn notifications on.</li></ol>
        <p class="small muted">Needs iOS 16.4 or later.</p>`
      : `<p class="muted">This browser doesn't support notifications.</p>`;
    return;
  }
  const [{ key }, sub] = await Promise.all([api("push/key"), pushSub()]);
  if (!$("#push")) return; // moved to another screen while loading
  if (!key) { box.innerHTML = `<p class="muted">Notifications aren't set up yet.</p>`; return; }
  const on = sub && Notification.permission === "granted";
  box.innerHTML = `<p>${on ? "On for this device." : Notification.permission === "denied"
    ? "Blocked. Allow notifications for Bakahan in your phone's settings, then come back here."
    : "Get calendar reminders and messages from admins, even when the app is closed."}</p>
    ${on ? `<div class="actions"><button class="btn small" id="ptest">Send a test</button><button class="btn ghost small" id="poff">Turn off</button></div>`
      : Notification.permission === "denied" ? "" : `<div class="actions"><button class="btn small" id="pon">Turn on notifications</button></div>`}
    <p class="small muted" role="status">${esc(note)}</p>`;
  const run = (id, fn) => {
    const b = $(id);
    if (b) b.onclick = async () => {
      b.disabled = true;
      let msg;
      try { msg = await fn(); } catch (e) { msg = e.message || "That didn't work. Try again."; }
      drawPush(msg);
    };
  };
  run("#pon", async () => {
    // iPhones only show the permission question straight after a tap, so ask before anything else.
    if (await Notification.requestPermission() !== "granted") return "Notifications weren't allowed.";
    await navigator.serviceWorker.register("/sw.js");
    const reg = await navigator.serviceWorker.ready;
    await saveSub(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
    return "";
  });
  run("#poff", async () => {
    await api("push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } });
    await sub.unsubscribe();
    return "Turned off for this device.";
  });
  run("#ptest", async () => {
    const { sent } = await api("push/test", { method: "POST", body: {} });
    return sent ? "Sent. It should appear in a few seconds." : "It couldn't be sent. Turn notifications off and on again.";
  });
}

async function more() {
  const [health, members, sum] = await Promise.all([api("health"), isAdmin() ? api("members") : null, api("summary")]);
  await needLists("cattle", "pens");
  view.innerHTML = `
    <h1>More</h1>
    ${bannersHtml(sum.banners)}
    ${isAdmin() ? `<div class="actions"><button class="btn ghost" id="post">Post a message</button></div>` : ""}
    <section class="card"><h2>Calendar</h2>${sum.events.length ? `<p class="muted">In the next 7 days</p><ul class="list" style="margin-bottom:12px">${sum.events.map(eventHtml).join("")}</ul>`
      : `<p class="muted">Nothing in the next 7 days.</p>`}
      <div class="actions"><a class="btn small" href="#calendar">Open calendar</a></div></section>
    <section class="card"><h2>Notifications</h2><div id="push"><p class="muted">Loading…</p></div></section>
    <section class="card"><h2>Treatments log</h2>
      <div class="actions"><button class="btn small" id="h">Record treatment</button></div>
      ${health.length ? `<div class="scroll"><table><tr><th>Date</th><th>What</th><th>Animal / pen</th><th>Product</th></tr>
      ${health.slice(0, 100).map((h) => `<tr data-h="${h.id}" style="cursor:pointer"><td>${fmtDate(h.date)}</td><td>${esc(KIND.find(([k]) => k === h.kind)?.[1] || h.kind)}</td>
        <td>${esc(h.tag || (h.pen_name ? "Pen " + h.pen_name : ""))}</td><td>${esc([h.product, h.dose].filter(Boolean).join(" · "))}</td></tr>`).join("")}</table></div>`
      : `<p class="muted">No treatments yet.</p>`}</section>
    ${members ? `<section class="card"><h2>People</h2>
      <p class="small muted">Admins see and manage everything. Staff can record cattle, weights, treatments, pens and feeds, but can't see money or prices, or delete entries.
      Anyone you add here must also be added to the Cloudflare Access policy for farm.bakahan.com.</p>
      <ul class="list">${members.map((m) => `<li class="row" data-m="${esc(m.email)}"><span class="main"><span class="title">${esc(m.name || m.email)}</span>
        <div class="sub">${esc(m.email)}${m.self ? " · you" : ""}</div></span><span class="right"><span class="tag ${m.active ? "" : "archived"}">${m.active ? cap(m.role) : "Removed"}</span></span></li>`).join("")}</ul>
      <div class="actions" style="margin-top:12px"><button class="btn small" id="addm">Add person</button></div></section>` : ""}
    ${sum.recent.length ? `<section class="card"><h2>Latest entries</h2><ul class="list">${sum.recent.map((x) =>
      `<li class="row" style="cursor:default"><span class="main"><span class="title">${esc(x.text)}</span><div class="sub">${fmtDate(x.date)} · ${esc(cap(x.kind))} · ${esc((x.created_by || "").split("@")[0])}</div></span></li>`).join("")}</ul></section>` : ""}
    <section class="card"><h2>Account</h2><p class="muted">Signed in as ${esc(S.me.name ? S.me.name + " · " : "")}${esc(S.me.email)} (${esc(cap(S.me.role))}).</p>
      <div class="actions"><button class="btn small" id="myname">Edit my name</button>
      <a class="btn ghost" href="/cdn-cgi/access/logout">Sign out</a></div></section>`;
  drawPush().catch((e) => { if ($("#push")) $("#push").innerHTML = `<p class="err">${esc(e.message)}</p>`; });
  if ($("#post")) $("#post").onclick = postBanner;
  $("#h").onclick = () => recordHealth();
  const editMyName = () => openForm({
    title: "Your name",
    fields: [{ name: "name", label: "Name", required: true }],
    values: { name: S.me.name },
    onSave: async (d) => {
      S.me = await api("me", { method: "PUT", body: { name: d.name } });
      setWho();
    },
  });
  $("#myname").onclick = editMyName;
  const memberFields = (m) => [
    { name: "name", label: "Name", value: m?.name },
    { name: "email", label: "Email", type: "email", required: true },
    { name: "role", label: "Role", type: "select", options: [["staff", "Staff"], ["admin", "Admin"]], required: true },
    { name: "active", label: "Access", type: "select", options: [[1, "Allowed"], [0, "Removed"]] },
  ];
  const saveMember = (d) => api("members", { method: "POST", body: { ...d, active: Number(d.active ?? 1) } });
  if (members) {
    $("#addm").onclick = () => openForm({ title: "Add person", fields: memberFields(), onSave: saveMember });
  }
  view.onclick = (e) => {
    bannerTap(e, sum.banners);
    const ev = e.target.closest("[data-ev]")?.dataset.ev;
    if (ev) editEvent(sum.events.find((x) => String(x.id) === ev));
    const hid = e.target.closest("[data-h]")?.dataset.h;
    if (hid) editHealth(health.find((x) => String(x.id) === hid));
    const em = e.target.closest("[data-m]")?.dataset.m;
    const m = members?.find((x) => x.email === em);
    if (m && m.self) editMyName();
    else if (m) openForm({ title: "Edit person", fields: memberFields(m), values: m, onSave: saveMember });
  };
}

// ---------------------------------------------------------------- router
const TABS = [
  ["cattle", "Cattle"], ["pens", "Pens"], ["feeds", "Feeds"], ["money", "Money", isAdmin], ["more", "More"],
];
const TABICON = {
  cattle: "M7 8c-2.5 0-4-1.5-4-4M17 8c2.5 0 4-1.5 4-4M7 8h10l-1 8a4 4 0 0 1-8 0zM10 17h4",
  pens: "M4 20V8M20 20V8M12 20V8M4 11h16M4 16h16",
  feeds: "M7 8h10l2 11a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM8 8l-1-4h10l-1 4M9 13h6",
  money: "M3 7h18v11H3zM12 15a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  more: "M4 7h16M4 12h16M4 17h16",
};

async function route() {
  const [path, qs] = (location.hash.slice(1) || "cattle").split("?");
  const params = new URLSearchParams(qs || "");
  const [section, id] = path.split("/");
  $("#tabs").innerHTML = TABS.filter(([, , show]) => !show || show())
    .map(([k, l]) => `<a href="#${k}" class="${k === section || (k === "cattle" && (section === "home" || section === "compare")) || (k === "more" && section === "calendar") ? "on" : ""}"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="${TABICON[k]}"/></svg>${l}</a>`).join("");
  view.onclick = view.ontouchstart = view.ontouchend = document.onkeydown = null;
  if (section !== "cattle" || !id) view.classList.remove("slide-next", "slide-prev");
  try {
    if (section === "cattle" && id) await cattleDetail(id);
    else if (section === "compare") await compare(params);
    else if (section === "pens") await pens();
    else if (section === "feeds" && id) await feedDetail(id);
    else if (section === "feeds") await feeds();
    else if (section === "money") await money(params);
    else if (section === "calendar") await calendar(params);
    else if (section === "more") await more();
    else await cattleList(params); // the first screen, and where old #home links go
  } catch (e) {
    view.innerHTML = `<p class="empty">${esc(e.message)}</p>`;
  }
}

function setWho() {
  $("#who").textContent = (S.me.name || S.me.email.split("@")[0]) + " · " + cap(S.me.role);
}

async function start() {
  try {
    S.me = await api("me");
  } catch (e) {
    view.innerHTML = `<div class="card"><h1>Not allowed yet</h1><p>${esc(e.message)}</p><a class="btn ghost" href="/cdn-cgi/access/logout">Sign out</a></div>`;
    return;
  }
  setWho();
  window.addEventListener("hashchange", () => { route(); window.scrollTo(0, 0); });
  route();
  if (canPush()) {
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (!e.data?.go) return;
      if (location.hash === e.data.go) route(); else location.hash = e.data.go;
    });
    // Keeps the server's copy current, and moves it to whoever is signed in on this device now.
    if (Notification.permission === "granted") pushSub().then((sub) => sub && saveSub(sub)).catch(() => {});
  }
}
start();
