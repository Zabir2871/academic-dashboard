// The auto study planner. Pure function: same input, same plan. The server uses it to save the plan,
// and the rules window uses it to show a live preview.
import { addDays, dayNumber, diffDays, toMin, toTime, weekdayOf } from './schedule.js';

export const RULE_TYPES = {
  daily: 'Read every day',
  before: 'Prepare before an exam or deadline',
  tomorrow: 'Extra time the day before',
  after_class: 'Revise after class',
  plan: 'My own plan',
};
export const EASY_RULES = ['daily', 'before', 'tomorrow', 'after_class'];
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
  by_marks: true, // exams that decide more marks get more time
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
  return { ...study, cap: p.cap, rules: study.rules.map((r) => (r.item_id || r.type === 'plan' ? r : { ...r, minutes: p.minutes[r.type], on: r.type in p.on ? p.on[r.type] : r.on, ...(r.type === 'before' ? { lead: p.lead[r.tags === 'deadline' ? 'deadline' : 'exam'] } : {}) })) };
}

/** Course weight 1 to 5: how strongly it counts when time is shared out. 3 is normal. */
export const WEIGHTS = [[1, 'Very little'], [2, 'Less'], [3, 'Normal'], [4, 'More'], [5, 'Most']];
const FACTOR = { 1: 0.6, 2: 0.8, 3: 1, 4: 1.25, 5: 1.5 };
export const weightFactor = (w) => FACTOR[w] || 1;
export const marksFactor = (worth) => (worth ? Math.min(1.6, Math.max(0.7, Math.sqrt(worth / 10))) : 1);
/** Plans the student built by hand keep running even when the automatic rules are off. */
export const planActive = (study) => !!study && (study.auto || (study.rules || []).some((r) => r.type === 'plan' && r.on));
/** A repeating order in which a course with weight 5 comes up five times as often as one with weight 1. */
export function rotation(courses) {
  const l = [...courses].sort((a, b) => a.id - b.id).map((c) => ({ id: c.id, w: c.weight || 3, cur: 0 }));
  if (!l.length) return [];
  if (l.every((x) => x.w === l[0].w)) return l.map((x) => x.id);
  const sum = l.reduce((n, x) => n + x.w, 0);
  return Array.from({ length: sum }, () => { l.forEach((x) => { x.cur += x.w; }); const top = l.reduce((a, b) => (b.cur > a.cur ? b : a)); top.cur -= sum; return top.id; });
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
const list2 = (l) => (l.length <= 2 ? l.join(', ') : `${l.slice(0, 2).join(', ')} and ${l.length - 2} more`);
/** Chapters with their topics: "Risk and return (Beta, CAPM)". */
export function names(units) {
  const by = new Map();
  for (const u of units) { const k = u.id || u.title; if (!by.has(k)) by.set(k, { title: u.chapter || u.title, topics: [] }); if (u.topic_id) by.get(k).topics.push(u.title); }
  const l = [...by.values()];
  return l.length === 1 && l[0].topics.length ? `${l[0].title} (${list2(l[0].topics)})` : list2(l.map((x) => x.title));
}
const tid = (t) => (t.topic_id ? `t${t.topic_id}` : t.id ? `#${t.id}` : `${t.course_id || ''}:${t.title}`);

/**
 * occurrences: from expand(), covering today .. today+horizon+60. Each needs .tag (tag row).
 * kept: sessions that must stay (done, edited, skipped, started, or written by the student).
 * finished: done study sessions, so chapters already prepared for an exam are not planned again.
 * carries: missed time the student chose to add to the next days.
 * topics, doneTopics: the topics inside chapters, and the ones the student has finished.
 * worth: {item_id: marks out of 100 it decides}, used when study.by_marks is on.
 */
export function buildPlan({ study, today, now = '00:00', horizon = 14, occurrences = [], courses = [], chapters = [], progress = {}, kept = [], doneKeys = new Set(), finished = [], carries = [], topics = [], doneTopics = new Set(), worth = {} }) {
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
  const rules = (study.rules || []).filter((r) => r.on && (study.auto !== false || r.type === 'plan'));
  const topicsOf = new Map();
  for (const t of topics) { if (!topicsOf.has(t.chapter_id)) topicsOf.set(t.chapter_id, []); topicsOf.get(t.chapter_id).push(t); }
  const cw = (id) => weightFactor(byId.get(id)?.weight);
  const mw = (o) => (study.by_marks === false ? 1 : marksFactor(worth[o.item_id]));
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
  /** A chapter as study units: its topics (or the chosen ones), or the chapter itself. */
  const split = (c, only) => {
    const all = topicsOf.get(c.id) || [];
    const some = only?.length ? all.filter((t) => only.includes(t.id)) : [];
    const l = some.length ? some : all;
    return l.length ? l.map((t) => ({ id: c.id, topic_id: t.id, title: t.title, chapter: c.title, course_id: c.course_id })) : [{ id: c.id, title: c.title, course_id: c.course_id }];
  };
  const isDone = (u) => (u.topic_id ? doneTopics.has(u.topic_id) || (progress[u.id] || 0) >= 100 : u.id ? (progress[u.id] || 0) >= 100 : false);
  const read = new Set(finished.filter((s) => s.done).flatMap((s) => (s.topics || []).filter((t) => t.topic_id).map(tid)));
  // What daily reading takes next: the first unfinished topics, moving on day by day.
  const queue = new Map();
  const ptr = new Map();
  const nextUnits = (cid, minutes, take) => {
    if (!queue.has(cid)) queue.set(cid, (chByCourse.get(cid) || []).flatMap((c) => split(c)).filter((u) => !isDone(u) && !read.has(tid(u))));
    const l = queue.get(cid);
    if (!l.length) return [];
    const at = (ptr.get(cid) || 0) % l.length;
    const n = l[at].topic_id ? Math.max(1, Math.round(minutes / 25)) : 1;
    const out = [];
    for (let i = at; i < l.length && out.length < n && l[i].id === l[at].id; i++) out.push(l[i]);
    if (take && l[at].topic_id) ptr.set(cid, at + out.length);
    return out;
  };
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
    let list = pick.flatMap((c) => split(c, (it.topic_ids || []).filter((id) => (topicsOf.get(c.id) || []).some((t) => t.id === id))));
    if (it.all_courses && !pick.length) {
      list = courses.flatMap((c) => { const ch = chByCourse.get(c.id) || []; return ch.length ? ch.flatMap((x) => split(x)) : [{ title: c.title, course_id: c.id }]; });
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
        const minutes = Math.max(5, round5(r.minutes * factor * mw(o) * cw(o.course_id))) - (keptMin[key] || 0);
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
      const c0 = covered.get(o.item_id);
      const left = all.filter((u) => !isDone(u) && !c0?.has(tid(u)) && !(u.topic_id && c0?.has(`#${u.id}`)));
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

  // ---- plans the student built: chosen courses, chapters and topics, with their own hours and weights ----
  for (const r of rules) {
    if (r.type !== 'plan') continue;
    const okDay = (d) => (r.days || ALL).includes(weekdayOf(d));
    let whole = 0;
    const days = [];
    for (let d = r.from; d <= r.until; d = addDays(d, 1)) {
      if (!okDay(d)) continue;
      whole += r.minutes;
      const key = `${r.id}:${d}`;
      const m = r.minutes - (keptMin[key] || 0);
      if (d >= today && m >= 5) days.push({ d, key, m });
    }
    const spentOn = new Map();
    for (const f of finished) if (f.done && ruleOf(f) === r.id && f.topics?.length) for (const t of f.topics) spentOn.set(tid(t), (spentOn.get(tid(t)) || 0) + lengthOf(f) / f.topics.length);
    const units = [];
    for (const cc of r.courses || []) {
      const c = byId.get(cc.id);
      if (!c) continue;
      const base = { cw: weightFactor(cc.weight), type: cc.type || c.my_type, share: cc.share ?? c.read_share };
      const chs = (cc.chapters || []).map((x) => ({ x, ch: chById.get(x.id) })).filter((x) => x.ch);
      if (!chs.length) units.push({ ...base, w: base.cw, title: c.title, course_id: c.id });
      const sum = chs.reduce((n, { x }) => n + weightFactor(x.weight), 0) || 1;
      for (const { x, ch } of chs) { const l = split(ch, x.topics); for (const u of l) units.push({ ...u, ...base, w: (base.cw * weightFactor(x.weight)) / (sum * l.length) }); }
    }
    const sumW = units.reduce((n, u) => n + u.w, 0) || 1;
    for (const u of units) u.left = isDone(u) ? 0 : Math.max(0, (whole * u.w) / sumW - (spentOn.get(tid(u)) || 0));
    const need = units.reduce((n, u) => n + u.left, 0);
    const budget = days.reduce((n, x) => n + x.m, 0);
    if (!need || !budget) continue;
    // Missed days squeeze the rest; finished topics give their time to the others, up to half as much again.
    const scale = Math.min(1.5, budget / need);
    const pieces = [];
    const qs = new Map();
    for (const u of units) { let m = u.left * scale; if (m < 1) continue; if (!qs.has(u.course_id)) qs.set(u.course_id, { l: [], all: 0, used: 0 }); const g = qs.get(u.course_id); g.all += m; while (m > 0.5) { const p = Math.min(study.session, m); g.l.push({ u, m: p }); m -= p; } }
    const groups = [...qs.values()];
    if (r.order === 'order') for (const g of groups) pieces.push(...g.l);
    else while (groups.some((g) => g.l.length)) { const g = groups.filter((x) => x.l.length).reduce((a, b) => (b.used / b.all < a.used / a.all - 1e-9 ? b : a)); const p = g.l.shift(); g.used += p.m; pieces.push(p); }
    for (const x of days) {
      let room = x.m;
      const day = [];
      while (room > 0.5 && pieces.length) {
        const last = day.at(-1);
        // No scraps: a short start is filled up from the same course, and a short end goes to it as well.
        const short = last && (last.m < 20 || room < 20);
        const at = short ? Math.max(0, pieces.findIndex((y) => y.u.course_id === last.u.course_id)) : 0;
        const p = pieces[at];
        const m = Math.min(room, p.m);
        if (last && last.u.id && last.u.course_id === p.u.course_id && (last.u.id === p.u.id || short || p.m < 20)) { last.m += m; if (!last.units.some((y) => tid(y) === tid(p.u))) last.units.push(p.u); } else day.push({ u: p.u, m, units: [p.u] });
        room -= m; p.m -= m;
        if (p.m <= 0.5) pieces.splice(at, 1);
      }
      let rest = round5(x.m - room);
      day.forEach((g, j) => {
        const m = j === day.length - 1 ? rest : Math.min(rest, Math.max(5, round5(g.m)));
        rest -= m;
        if (m < 5) return;
        const n = courseName(byId.get(g.u.course_id));
        put(x.d, { key: x.key, pri: 0.5 + j / 1000, minutes: m, kind: 'plan', course_id: g.u.course_id, item_id: null, item_date: null, notify: r.notify !== false, net: true, nocap: true, windows: [{ a: toMin(r.start), b: toMin(r.end) }], type: g.u.type, share: g.u.share,
          topics: g.units.map(({ id, topic_id, title, chapter, course_id }) => ({ id, topic_id, title, chapter, course_id })), title: g.u.id ? `${n}: ${names(g.units)}` : `${n}: study` });
      });
    }
  }

  // ---- missed time brought forward ----
  const carried = new Map(); // date|course|item -> {minutes,title}
  for (const c of study.auto === false ? [] : carries) {
    carryShare(c.minutes, c.days).forEach((m, i) => {
      const d = addDays(c.from_date, i);
      if (!m || d < today || (c.item_id && c.item_date && c.item_date <= d)) return;
      const k = `c${c.course_id || 0}:${c.item_id || 0}:${d}`;
      const x = carried.get(k) || { d, key: k, minutes: 0, course_id: c.course_id, item_id: c.item_id, item_date: c.item_date, title: c.title };
      x.minutes += m;
      carried.set(k, x);
    });
  }

  const turns = rotation(courses);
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
          demands.push({ key: `${r.id}:${o.key}:${d}`, pri: 0, minutes: Math.max(5, round5(r.minutes * mw(o) * cw(o.course_id))), kind: o.tag.kind === 'deadline' ? 'assignment' : 'exam', course_id: o.course_id, item_id: o.item_id, item_date: o.orig_date, notify, topics: [], title: o.tag.kind === 'deadline' ? `Finish ${o.title || o.tag.name}` : `Last revision for ${what}` });
        }
      } else if (r.type === 'after_class') {
        const seen = new Set();
        for (const o of live) {
          if (o.date !== d || o.tag?.kind !== 'class' || !o.course_id || seen.has(o.course_id)) continue;
          seen.add(o.course_id);
          demands.push({ key: `${r.id}:${o.course_id}:${d}`, pri: 2, minutes: Math.max(5, round5(r.minutes * cw(o.course_id))), kind: 'review', course_id: o.course_id, item_id: null, item_date: null, notify, topics: [], title: `Go over today's ${courseName(byId.get(o.course_id))} class` });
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
        if (cid == null && courses.length) cid = turns[dayNumber(d) % turns.length];
        const c = byId.get(cid);
        const us = c ? nextUnits(cid, r.minutes, (keptMin[`${r.id}:${d}`] || 0) < r.minutes) : [];
        const verb = c?.my_type === 'math' ? 'Practise' : 'Read';
        demands.push({ key: `${r.id}:${d}`, pri: 3, minutes: r.minutes, kind: 'daily', course_id: c ? cid : null, item_id: null, item_date: null, notify, topics: us, title: c ? (us.length ? `${verb} ${courseName(c)}: ${names(us)}` : `${verb} ${courseName(c)}`) : 'Reading time' });
      }
    }
    for (const x of carried.values()) {
      if (x.d !== d) continue;
      const near = demands.find((m) => m.course_id === x.course_id && x.course_id);
      demands.push({ key: x.key, pri: near ? near.pri + 0.00001 : 1.5, minutes: x.minutes, kind: x.item_id ? 'exam' : 'daily', course_id: x.course_id, item_id: x.item_id, item_date: x.item_date, notify: true, topics: [], carry: true, title: `Catch up: ${x.title}` });
    }
    if (!demands.length) continue;

    const windows = (study.windows || []).filter((w) => w.days.includes(wd) && w.start < w.end).map((w) => ({ a: toMin(w.start), b: toMin(w.end) })).sort((x, y) => x.a - y.a);
    const taken = d === today ? [[0, Math.ceil(toMin(now) / 5) * 5]] : [];
    for (const o of live) if (o.date === d && o.start && o.end) taken.push([toMin(o.start), toMin(o.end)]);
    let used = 0;
    for (const s of kept) {
      if (s.date !== d || s.skipped) continue;
      used += lengthOf(s);
      if (s.start_time && s.end_time) taken.push([toMin(s.start_time) - study.rest, toMin(s.end_time) + study.rest]);
    }
    const free = (ws) => taken.reduce((l, [a, b]) => subtract(l, a, b), ws).filter((x) => x.b - x.a >= 5);

    const cap = study.cap || 1440;
    demands.sort((a, b) => a.pri - b.pri || a.key.localeCompare(b.key));
    for (const m of demands) {
      let left = m.minutes - (m.net ? 0 : keptMin[m.key] || 0);
      const c = byId.get(m.course_id);
      while (left >= 5) {
        const room = m.nocap ? left : Math.min(left, cap - used);
        const need = Math.min(15, room);
        const slot = room >= 5 ? free(m.windows || windows).find((s) => s.b - s.a >= need) : null;
        if (!slot) { missed.push({ date: d, title: m.title, minutes: left, reason: room < 5 ? 'cap' : 'space', rule: m.key.split(':')[0] }); break; }
        let len = Math.min(study.session, room, slot.b - slot.a);
        if (room - len > 0 && room - len < 15 && slot.b - slot.a >= room) len = room;
        const split2 = m.kind === 'assignment' ? { read_min: len, math_min: 0 } : splitTime(len, m.type || c?.my_type, m.share ?? c?.read_share);
        sessions.push({ date: d, start_time: toTime(slot.a), end_time: toTime(slot.a + len), title: m.title, course_id: m.course_id ?? null, item_id: m.item_id ?? null, item_date: m.item_date ?? null, kind: m.kind, rule_key: m.key, ...split2, topics: m.topics, carry: !!m.carry, notify: m.notify });
        taken.push([slot.a - study.rest, slot.a + len + study.rest]);
        if (!m.nocap) used += len;
        left -= len;
      }
    }
  }
  sessions.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  return { sessions, missed };
}
/** Which rule a session came from. */
export const ruleOf = (s) => (s.rule_key || '').split(':')[0];
