// Turns routine items (weekly classes + one-off events) into real dated occurrences.
// Used by both the server and the browser. Dates are 'YYYY-MM-DD', times are 'HH:MM'.

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const DAY_MS = 86400000;
export const toMs = (d) => Date.parse(d + 'T00:00:00Z');
export const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d, n) => fromMs(toMs(d) + n * DAY_MS);
export const diffDays = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY_MS); // b - a
export const weekdayOf = (d) => new Date(toMs(d)).getUTCDay();
export const dayNumber = (d) => Math.round(toMs(d) / DAY_MS);
export const toMin = (t) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
export const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const startOfWeek = (d, weekStart = 0) => addDays(d, -((weekdayOf(d) - weekStart + 7) % 7));

export function nowIn(tz = 'Asia/Dhaka', at = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function clock(t, h24 = false) {
  if (!t) return '';
  if (h24) return t;
  const m = toMin(t);
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
export function span(start, end, h24 = false) {
  if (!start) return 'Any time';
  if (!end) return clock(start, h24);
  const a = clock(start, h24);
  const b = clock(end, h24);
  return h24 || a.slice(-2) !== b.slice(-2) ? `${a} to ${b}` : `${a.slice(0, -3)} to ${b}`;
}
export function niceDate(d, { year = false, weekday = true, short = true } = {}) {
  const [y, m, day] = d.split('-').map(Number);
  const w = (short ? DAYS_SHORT : DAYS)[weekdayOf(d)];
  const mo = short ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1];
  return `${weekday ? w + ', ' : ''}${day} ${mo}${year ? ' ' + y : ''}`;
}
export function relativeDay(d, today) {
  const n = diffDays(today, d);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n > 1) return `In ${n} days`;
  return `${-n} days ago`;
}
export function duration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '0m';
}

/**
 * items: routine_items rows. exceptions: one-date changes to weekly items.
 * holidays: {semester_id|null, from_date, until_date, title}. semesters: give weekly items their outer limits.
 */
export function expand({ items = [], exceptions = [], holidays = [], semesters = [] }, from, to) {
  const semById = new Map(semesters.map((s) => [s.id, s]));
  const exByItem = new Map();
  for (const e of exceptions) {
    if (!exByItem.has(e.item_id)) exByItem.set(e.item_id, new Map());
    exByItem.get(e.item_id).set(e.date, e);
  }
  const isOff = (item, date) =>
    !item.owner_id && holidays.some((h) => (h.semester_id == null || h.semester_id === item.semester_id) && h.from_date <= date && (h.until_date || h.from_date) >= date);
  const out = [];
  const push = (item, origDate, ex) => {
    const moved = ex && ex.action === 'change';
    const date = (moved && ex.new_date) || origDate;
    if (date < from || date > to) return;
    out.push({
      key: `${item.id}@${origDate}`,
      item_id: item.id,
      item,
      orig_date: origDate,
      date,
      start: (moved && ex.new_start) || item.start_time || null,
      end: (moved && ex.new_end) || item.end_time || null,
      room: (moved && ex.new_room) || item.room || '',
      title: item.title || '',
      tag_id: item.tag_id,
      course_id: item.course_id,
      personal: !!item.owner_id,
      group_id: item.group_id || null,
      cancelled: !!item.cancelled || (ex && ex.action === 'cancel') || false,
      changed: !!moved,
      change_note: (ex && ex.note) || '',
    });
  };
  for (const item of items) {
    if (item.repeat !== 'weekly') {
      if (item.date) push(item, item.date, null);
      continue;
    }
    const sem = semById.get(item.semester_id);
    const start = item.from_date || sem?.start_date || item.created_on || from;
    const end = item.until_date || sem?.end_date || null;
    const ex = exByItem.get(item.id);
    const lo = start > from ? start : from;
    const hi = end && end < to ? end : to;
    if (lo <= hi) {
      let d = addDays(lo, (item.weekday - weekdayOf(lo) + 7) % 7);
      for (; d <= hi; d = addDays(d, 7)) {
        const e = ex?.get(d);
        if (isOff(item, d) && !(e && e.action === 'change')) continue;
        push(item, d, e);
      }
    }
    // classes moved INTO this window from a date outside it
    if (ex) {
      for (const e of ex.values()) {
        if (e.action !== 'change' || !e.new_date) continue;
        const visited = e.date >= lo && e.date <= hi;
        if (!visited && e.date >= start && (!end || e.date <= end)) push(item, e.date, e);
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.start || '00:00').localeCompare(b.start || '00:00') || a.item_id - b.item_id);
}

export function overlaps(a, b) {
  if (!a.start || !a.end || !b.start || !b.end || a.date !== b.date) return false;
  return a.start < b.end && b.start < a.end;
}

export function holidayOn(holidays, semesterId, date) {
  return holidays.find((h) => (h.semester_id == null || h.semester_id === semesterId) && h.from_date <= date && (h.until_date || h.from_date) >= date);
}

/** Lays overlapping entries side by side. Each has a and b (start and end in minutes). */
export function lanes(list) {
  const out = [];
  let group = [], end = 0;
  const flush = () => { const n = Math.max(0, ...group.map((g) => g.lane)) + 1; group.forEach((g) => { g.of = n; }); group = []; };
  for (const e of [...list].sort((a, b) => a.a - b.a || b.b - a.b)) {
    if (e.a >= end && group.length) flush();
    const used = new Set(group.filter((g) => g.b > e.a).map((g) => g.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    const x = { ...e, lane };
    group.push(x);
    out.push(x);
    end = Math.max(end, e.b);
  }
  flush();
  return out;
}
