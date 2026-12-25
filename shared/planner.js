// The auto study planner. Pure function: same input, same plan. The server uses it to save the plan,
// and the rules window uses it to show a live preview.
import { addDays, dayNumber, diffDays, toMin, toTime, weekdayOf } from './schedule.js';

export const RULE_TYPES = {
  daily: 'Read every day',
  before: 'Prepare before an exam or deadline',
  tomorrow: 'Extra time the day before',
  after_class: 'Revise after class',
};
export const STUDY_TYPES = [['theory', 'Theory'], ['math', 'Math'], ['both', 'Both']];
const ALL = [0, 1, 2, 3, 4, 5, 6];

export const DEFAULT_STUDY = {
  auto: false,
  windows: [{ days: ALL, start: '19:00', end: '22:30' }],
  session: 50,
  rest: 10,
  cap: 210,
  missed: 'ask', // ask | auto | drop
  missed_days: 3,
  rules: [
    { id: 'r1', type: 'daily', on: true, minutes: 60, days: ALL, focus: 'rotate', notify: true },
    { id: 'r2', type: 'tomorrow', on: true, minutes: 60, tags: 'exam', notify: true },
    { id: 'r3', type: 'before', on: true, minutes: 60, lead: 4, ramp: true, tags: 'exam', notify: true },
    { id: 'r4', type: 'before', on: true, minutes: 40, lead: 5, ramp: false, tags: 'deadline', notify: true },
    { id: 'r5', type: 'after_class', on: false, minutes: 20, notify: true },
  ],
};
/** One-tap starting points in the rules window. */
export const PRESETS = [
  ['Light', '30 minutes a day, exams from 3 days before', { cap: 120, minutes: { daily: 30, tomorrow: 45, before: 40, after_class: 15 }, lead: { exam: 3, deadline: 3 }, on: { daily: true, after_class: false } }],
  ['Steady', '1 hour a day, exams from 4 days before', { cap: 210, minutes: { daily: 60, tomorrow: 60, before: 60, after_class: 20 }, lead: { exam: 4, deadline: 5 }, on: { daily: true, after_class: false } }],
  ['Exam season', 'Exams from 7 days before, revision after class', { cap: 330, minutes: { daily: 30, tomorrow: 90, before: 90, after_class: 20 }, lead: { exam: 7, deadline: 5 }, on: { daily: true, after_class: true } }],
];
export function applyPreset(study, p) {
  return { ...study, cap: p.cap, rules: study.rules.map((r) => (r.item_id ? r : { ...r, minutes: p.minutes[r.type], on: r.type in p.on ? p.on[r.type] : r.on, ...(r.type === 'before' ? { lead: p.lead[r.tags === 'deadline' ? 'deadline' : 'exam'] } : {}) })) };
}

const courseName = (c) => c?.short || c?.code || c?.title || '';
const round5 = (n) => Math.round(n / 5) * 5;
export const lengthOf = (s) => (s.start_time && s.end_time ? toMin(s.end_time) - toMin(s.start_time) : 0);

/** How a session divides into reading and math, from the kind of course it is. */
export function splitTime(len, type = 'theory', share = 50) {
  if (type === 'math') return { read_min: 0, math_min: len };
  if (type !== 'both' || len < 10) return { read_min: len, math_min: 0 };
  const read = Math.min(len - 5, Math.max(5, round5((len * share) / 100)));
  return { read_min: read, math_min: len - read };
}
/** The parts a session is ticked off by. */
export function partsOf(s) {
  if (s.kind === 'assignment') return [{ key: 'read', label: 'Work', long: 'Work on it', min: lengthOf(s), done: s.read_done || s.done }];
  const out = [];
  if (s.read_min || !s.math_min) out.push({ key: 'read', label: 'Read', long: 'Read theory', min: s.read_min || lengthOf(s), done: s.read_done || s.done });
  if (s.math_min) out.push({ key: 'math', label: 'Math', long: 'Practise math', min: s.math_min, done: s.math_done || s.done });
  return out;
}
export const missedMinutes = (s) => partsOf(s).filter((p) => !p.done).reduce((n, p) => n + p.min, 0);
export const isMissed = (s, today, time) => !s.done && !s.skipped && !s.missed && (s.date < today || (s.date === today && !!s.end_time && s.end_time <= time));

/** Missed time, spread over the next days: more on the first day, less on the last. */
export function carryShare(minutes, days) {
  const total = (days * (days + 1)) / 2;
  const out = [];
  let left = minutes;
  for (let i = 0; i < days; i++) {
    const m = i === days - 1 ? left : Math.min(left, Math.max(5, round5((minutes * (days - i)) / total)));
    out.push(m);
    left -= m;
  }
  return out;
}

function subtract(slots, a, b) {
  const out = [];
  for (const s of slots) {
    if (b <= s.a || a >= s.b) { out.push(s); continue; }
    if (a > s.a) out.push({ a: s.a, b: a });
    if (b < s.b) out.push({ a: b, b: s.b });
  }
  return out;
}
/** Shares a list out over n days. With fewer things than days, one thing takes several days. */
export function spread(list, n) {
  if (!list.length || n < 1) return Array.from({ length: Math.max(0, n) }, () => []);
  return Array.from({ length: n }, (_, i) => (list.length >= n ? list.slice(Math.floor((i * list.length) / n), Math.floor(((i + 1) * list.length) / n)) : [list[Math.floor((i * list.length) / n)]]));
}
const names = (units) => (units.length <= 2 ? units.map((u) => u.title).join(', ') : `${units.slice(0, 2).map((u) => u.title).join(', ')} and ${units.length - 2} more`);
const tid = (t) => (t.id ? `#${t.id}` : `${t.course_id || ''}:${t.title}`);

/**
 * occurrences: from expand(), covering today .. today+horizon+60. Each needs .tag (tag row).
 * kept: sessions that must stay (done, edited, skipped, started, or written by the student).
 * finished: done study sessions, so chapters already prepared for an exam are not planned again.
 * carries: missed time the student chose to add to the next days.
 */
export function buildPlan({ study, today, now = '00:00', horizon = 14, occurrences = [], courses = [], chapters = [], progress = {}, kept = [], doneKeys = new Set(), finished = [], carries = [] }) {
  const sessions = [];
  const missed = [];
  const byId = new Map(courses.map((c) => [c.id, c]));
  const chById = new Map(chapters.map((c) => [c.id, c]));
  const chByCourse = new Map();
  for (const c of chapters) {
    if (!chByCourse.has(c.course_id)) chByCourse.set(c.course_id, []);
    chByCourse.get(c.course_id).push(c);
  }
  const live = occurrences.filter((o) => !o.cancelled);
  const targets = live.filter((o) => o.tag && (o.tag.kind === 'exam' || o.tag.kind === 'deadline') && !doneKeys.has(o.key));
  const rules = (study.rules || []).filter((r) => r.on);
  // A plan made for one exam replaces the general countdown for that exam.
  const single = new Set(rules.filter((r) => r.type === 'before' && r.item_id).map((r) => r.item_id));
  const matches = (r, o) => {
    if (r.item_id) return o.item_id === r.item_id;
    if (r.type === 'before' && single.has(o.item_id)) return false;
    if (Array.isArray(r.tags)) return r.tags.includes(o.tag_id);
    return o.tag.kind === (r.tags || 'exam');
  };
  const mastery = (cid) => {
    const list = chByCourse.get(cid) || [];
    return list.length ? list.reduce((s, c) => s + (progress[c.id] || 0), 0) / list.length : 0;
  };
  const nextChapter = (cid) => (chByCourse.get(cid) || []).find((c) => (progress[c.id] || 0) < 100);
  const covered = new Map();
  for (const s of finished) {
    if (!s.item_id || !s.done) continue;
    if (!covered.has(s.item_id)) covered.set(s.item_id, new Set());
    for (const t of s.topics || []) covered.get(s.item_id).add(tid(t));
  }
  // Everything an exam covers: its chapters, extra lines of syllabus, or all courses for a combined viva.
  const unitsOf = (o) => {
    const it = o.item;
    const pick = (it.chapter_ids || []).map((id) => chById.get(id)).filter(Boolean);
    let list = pick.map((c) => ({ id: c.id, title: c.title, course_id: c.course_id }));
    if (it.all_courses && !pick.length) {
      list = courses.flatMap((c) => { const ch = chByCourse.get(c.id) || []; return ch.length ? ch.map((x) => ({ id: x.id, title: x.title, course_id: c.id })) : [{ title: c.title, course_id: c.id }]; });
    }
    for (const line of String(it.syllabus || '').split('\n').map((x) => x.trim()).filter(Boolean)) list.push({ title: line, course_id: o.course_id || null });
    return list;
  };
  const keptMin = {};
  for (const s of kept) if (s.rule_key) keptMin[s.rule_key] = (keptMin[s.rule_key] || 0) + lengthOf(s);

  // ---- countdowns, worked out over the whole countdown at once ----
  const countdown = new Map(); // date -> demands
  const put = (d, x) => { if (!countdown.has(d)) countdown.set(d, []); countdown.get(d).push(x); };
  for (const r of rules) {
    if (r.type !== 'before') continue;
    for (const o of targets) {
      if (!matches(r, o) || o.date <= today) continue;
      const start = addDays(o.date, -r.lead);
      const days = [];
      for (let d = start > today ? start : today; d < o.date; d = addDays(d, 1)) {
        const pos = r.lead - diffDays(d, o.date);
        const factor = r.ramp && r.lead > 1 ? 0.6 + (0.8 * pos) / (r.lead - 1) : 1;
        const key = `${r.id}:${o.key}:${d}`;
        const minutes = round5(r.minutes * factor) - (keptMin[key] || 0);
        if (minutes >= 5) days.push({ d, key, minutes });
      }
      const c = byId.get(o.course_id);
      const base = { item_id: o.item_id, item_date: o.orig_date, notify: r.notify !== false, net: true };
      const pri = (d) => 1 + diffDays(d, o.date) / 100;
      const what = o.title || o.tag.name;
      if (o.tag.kind === 'deadline') {
        for (const x of days) put(x.d, { ...base, key: x.key, pri: pri(x.d), minutes: x.minutes, kind: 'assignment', course_id: o.course_id, topics: [], title: c ? `${courseName(c)}: Work on ${what}` : `Work on ${what}` });
        continue;
      }
      const all = unitsOf(o);
      const left = all.filter((u) => !covered.get(o.item_id)?.has(tid(u)));
      const last = days.length > 1 && all.length && days.at(-1).d === addDays(o.date, -1) ? days.at(-1) : null; // the day before is for revision
      const work = last ? days.slice(0, -1) : days;
      const shares = spread(left, work.length);
      const say = (cid, text) => { const n = courseName(byId.get(cid)); return n ? `${n}: ${text}` : text[0].toUpperCase() + text.slice(1); };
      work.forEach((x, i) => {
        const units = shares[i];
        if (!units.length) { put(x.d, { ...base, key: x.key, pri: pri(x.d), minutes: x.minutes, kind: 'exam', course_id: o.course_id, topics: [], title: say(o.course_id, all.length ? `revise for ${what}` : `prepare for ${what}`) }); return; }
        const parts = [];
        if (x.minutes / units.length >= 25) for (const u of units) parts.push([u]);
        else for (const u of units) { const p = parts.find((y) => y[0].course_id === u.course_id); if (p) p.push(u); else parts.push([u]); }
        let rest = x.minutes;
        parts.forEach((units2, j) => {
          const m = j === parts.length - 1 ? rest : Math.max(10, round5((x.minutes * units2.length) / units.length));
          rest = Math.max(0, rest - m);
          if (m >= 5) put(x.d, { ...base, key: x.key, pri: pri(x.d) + j / 10000, minutes: m, kind: 'exam', course_id: units2[0].course_id ?? o.course_id, topics: units2, title: say(units2[0].course_id ?? o.course_id, names(units2)) });
        });
      });
      if (last) put(last.d, { ...base, key: last.key, pri: pri(last.d), minutes: last.minutes, kind: 'exam', course_id: o.course_id, topics: left.length && !work.length ? left : [], title: say(o.course_id, `revise everything for ${what}`) });
    }
  }

  // ---- missed time brought forward ----
  const carried = new Map(); // date|course|item -> {minutes,title}
  for (const c of carries) {
    carryShare(c.minutes, c.days).forEach((m, i) => {
      const d = addDays(c.from_date, i);
      if (!m || d < today || (c.item_id && c.item_date && c.item_date <= d)) return;
      const k = `c${c.course_id || 0}:${c.item_id || 0}:${d}`;
      const x = carried.get(k) || { d, key: k, minutes: 0, course_id: c.course_id, item_id: c.item_id, item_date: c.item_date, title: c.title };
      x.minutes += m;
      carried.set(k, x);
    });
  }

  for (let i = 0; i < horizon; i++) {
    const d = addDays(today, i);
    const wd = weekdayOf(d);
    const demands = [...(countdown.get(d) || [])];

    for (const r of rules) {
      const notify = r.notify !== false;
      if (r.type === 'tomorrow') {
        for (const o of targets) {
          if (diffDays(d, o.date) !== 1 || !matches(r, o)) continue;
          const c = byId.get(o.course_id);
          const what = [courseName(c), o.tag.name].filter(Boolean).join(' ');
          demands.push({ key: `${r.id}:${o.key}:${d}`, pri: 0, minutes: r.minutes, kind: o.tag.kind === 'deadline' ? 'assignment' : 'exam', course_id: o.course_id, item_id: o.item_id, item_date: o.orig_date, notify, topics: [], title: o.tag.kind === 'deadline' ? `Finish ${o.title || o.tag.name}` : `Last revision for ${what}` });
        }
      } else if (r.type === 'after_class') {
        const seen = new Set();
        for (const o of live) {
          if (o.date !== d || o.tag?.kind !== 'class' || !o.course_id || seen.has(o.course_id)) continue;
          seen.add(o.course_id);
          demands.push({ key: `${r.id}:${o.course_id}:${d}`, pri: 2, minutes: r.minutes, kind: 'review', course_id: o.course_id, item_id: null, item_date: null, notify, topics: [], title: `Go over today's ${courseName(byId.get(o.course_id))} class` });
        }
      } else if (r.type === 'daily') {
        if (r.days && !r.days.includes(wd)) continue;
        let cid = null;
        if (typeof r.focus === 'number') cid = r.focus;
        else if (r.focus === 'weak') cid = [...courses].sort((a, b) => mastery(a.id) - mastery(b.id) || a.id - b.id)[0]?.id ?? null;
        else if (r.focus === 'tomorrow') {
          const next = live.filter((o) => o.date === addDays(d, 1) && o.tag?.kind === 'class' && o.course_id);
          cid = next.length ? next[dayNumber(d) % next.length].course_id : null;
        }
        if (cid == null && courses.length) cid = [...courses].sort((a, b) => a.id - b.id)[dayNumber(d) % courses.length].id;
        const c = byId.get(cid);
        const ch = c ? nextChapter(cid) : null;
        const verb = c?.my_type === 'math' ? 'Practise' : 'Read';
        demands.push({ key: `${r.id}:${d}`, pri: 3, minutes: r.minutes, kind: 'daily', course_id: c ? cid : null, item_id: null, item_date: null, notify, topics: ch ? [{ id: ch.id, title: ch.title, course_id: cid }] : [], title: c ? (ch ? `${verb} ${courseName(c)}: ${ch.title}` : `${verb} ${courseName(c)}`) : 'Reading time' });
      }
    }
    for (const x of carried.values()) {
      if (x.d !== d) continue;
      const near = demands.find((m) => m.course_id === x.course_id && x.course_id);
      demands.push({ key: x.key, pri: near ? near.pri + 0.00001 : 1.5, minutes: x.minutes, kind: x.item_id ? 'exam' : 'daily', course_id: x.course_id, item_id: x.item_id, item_date: x.item_date, notify: true, topics: [], carry: true, title: `Catch up: ${x.title}` });
    }
    if (!demands.length) continue;

    let free = (study.windows || []).filter((w) => w.days.includes(wd) && w.start < w.end).map((w) => ({ a: toMin(w.start), b: toMin(w.end) })).sort((x, y) => x.a - y.a);
    if (d === today) free = subtract(free, 0, Math.ceil(toMin(now) / 5) * 5);
    for (const o of live) if (o.date === d && o.start && o.end) free = subtract(free, toMin(o.start), toMin(o.end));
    let used = 0;
    for (const s of kept) {
      if (s.date !== d || s.skipped) continue;
      used += lengthOf(s);
      if (s.start_time && s.end_time) free = subtract(free, toMin(s.start_time) - study.rest, toMin(s.end_time) + study.rest);
    }

    const cap = study.cap || 1440;
    demands.sort((a, b) => a.pri - b.pri || a.key.localeCompare(b.key));
    for (const m of demands) {
      let left = m.minutes - (m.net ? 0 : keptMin[m.key] || 0);
      const c = byId.get(m.course_id);
      while (left >= 5) {
        const room = Math.min(left, cap - used);
        const need = Math.min(15, room);
        const slot = room >= 5 ? free.find((s) => s.b - s.a >= need) : null;
        if (!slot) { missed.push({ date: d, title: m.title, minutes: left, reason: room < 5 ? 'cap' : 'space' }); break; }
        let len = Math.min(study.session, room, slot.b - slot.a);
        if (room - len > 0 && room - len < 15 && slot.b - slot.a >= room) len = room;
        const split = m.kind === 'assignment' ? { read_min: len, math_min: 0 } : splitTime(len, c?.my_type, c?.read_share);
        sessions.push({ date: d, start_time: toTime(slot.a), end_time: toTime(slot.a + len), title: m.title, course_id: m.course_id ?? null, item_id: m.item_id ?? null, item_date: m.item_date ?? null, kind: m.kind, rule_key: m.key, ...split, topics: m.topics, carry: !!m.carry, notify: m.notify });
        slot.a += len + study.rest;
        used += len;
        left -= len;
      }
      free = free.filter((s) => s.b - s.a >= 5);
    }
  }
  sessions.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  return { sessions, missed };
}
/** Which rule a session came from. */
export const ruleOf = (s) => (s.rule_key || '').split(':')[0];
