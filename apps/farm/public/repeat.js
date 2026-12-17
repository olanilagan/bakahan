// Calendar date maths, used by both the app and the Worker. Dates are YYYY-MM-DD text.
export const addDays = (ymd, n) => new Date(Date.parse(ymd) + n * 86400000).toISOString().slice(0, 10);
export const dayDiff = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

// Same day n months later, or that month's last day when it is shorter.
export function addMonths(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

const DAYS = { daily: 1, weekly: 7, biweekly: 14 };
const MONTHS = { monthly: 1, quarterly: 3, yearly: 12 };

// Every time an event happens between two dates (inclusive), counting any that are still running.
// Each one carries `series`, the dates the event was saved with, for editing.
export function occurrences(ev, from, to) {
  const length = ev.end_date ? Math.max(0, dayDiff(ev.date, ev.end_date)) : 0;
  const days = DAYS[ev.repeat], months = MONTHS[ev.repeat];
  const gap = dayDiff(ev.date, from) - length;
  let i = gap > 0 ? Math.floor(days ? gap / days : months ? gap / (31 * months) : 0) : 0;
  const out = [];
  for (; ; i++) {
    const date = days ? addDays(ev.date, i * days) : months ? addMonths(ev.date, i * months) : ev.date;
    if (date > to || (ev.repeat && ev.repeat_until && date > ev.repeat_until)) break;
    const end = length ? addDays(date, length) : null;
    if ((end || date) >= from) out.push({ ...ev, date, end_date: end, series: { date: ev.date, end_date: ev.end_date } });
    if (!days && !months) break;
  }
  return out;
}
export const byDate = (a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")) || a.id - b.id;

// The reminder that came due in the hour up to `now` ("YYYY-MM-DD HH:MM", Manila time), if any.
// remind_mode: once = only then; again = also on the day; daily = every day until the day.
export function dueReminder(ev, now) {
  if (ev.remind_days == null) return null;
  const at = (ymdhm) => Date.parse(ymdhm.replace(" ", "T") + "Z");
  const today = now.slice(0, 10);
  for (const day of [today, addDays(today, -1)]) {
    const slot = `${day} ${ev.remind_time || "07:00"}`;
    const late = at(now) - at(slot);
    if (late < 0 || late >= 3600000 || (ev.reminded && ev.reminded >= slot)) continue;
    const hit = occurrences(ev, day, addDays(day, ev.remind_days)).find((o) => {
      const left = dayDiff(day, o.date);
      return left >= 0 && (left === ev.remind_days || ev.remind_mode === "daily" || (ev.remind_mode === "again" && left === 0));
    });
    if (hit) return { slot, days: dayDiff(today, hit.date), date: hit.date };
  }
  return null;
}
