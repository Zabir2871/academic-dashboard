// The auto study planner. Pure function: same input, same plan.
import { addDays, dayNumber, diffDays, toMin, toTime, weekdayOf } from './schedule.js';

export const RULE_TYPES = {
  daily: 'Read every day',
  before: 'Prepare before an exam or deadline',
  tomorrow: 'Extra time the day before',
  after_class: 'Revise after class',
};

export const DEFAULT_STUDY = {
  auto: false,
  windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '19:00', end: '22:30' }],
  session: 50,
  rest: 10,
  cap: 210,
  rules: [
    { id: 'r1', type: 'daily', on: true, minutes: 60, days: [0, 1, 2, 3, 4, 5, 6], focus: 'rotate' },
    { id: 'r2', type: 'tomorrow', on: true, minutes: 60, tags: 'exam' },
    { id: 'r3', type: 'before', on: true, minutes: 60, lead: 4, ramp: true, tags: 'exam' },
    { id: 'r4', type: 'before', on: true, minutes: 40, lead: 5, ramp: false, tags: 'deadline' },
    { id: 'r5', type: 'after_class', on: false, minutes: 20 },
  ],
};

const courseName = (c) => c?.short || c?.code || c?.title || '';

function subtract(slots, a, b) {
  const out = [];
  for (const s of slots) {
    if (b <= s.a || a >= s.b) { out.push(s); continue; }
    if (a > s.a) out.push({ a: s.a, b: a });
    if (b < s.b) out.push({ a: b, b: s.b });
  }
  return out;
}

/**
 * occurrences: from expand(), covering today .. today+horizon+60. Each needs .tag (tag row).
 * kept: sessions that must stay (done, edited, skipped, or written by the student).
 */
export function buildPlan({ study, today, now = '00:00', horizon = 14, occurrences = [], courses = [], chapters = [], progress = {}, kept = [], doneKeys = new Set() }) {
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

  for (let i = 0; i < horizon; i++) {
    const d = addDays(today, i);
    const wd = weekdayOf(d);
    const demands = [];

    for (const r of rules) {
      if (r.type === 'tomorrow') {
        for (const o of targets) {
          if (diffDays(d, o.date) !== 1 || !matches(r, o)) continue;
          const c = byId.get(o.course_id);
          demands.push({ key: `${r.id}:${o.key}:${d}`, pri: 0, minutes: r.minutes, kind: 'exam', course_id: o.course_id, item_id: o.item_id, item_date: o.orig_date,
            title: o.tag.kind === 'deadline' ? `Finish ${o.title || o.tag.name}` : `Last revision for ${[courseName(c), o.tag.name].filter(Boolean).join(' ')}` });
        }
      } else if (r.type === 'before') {
        for (const o of targets) {
          const left = diffDays(d, o.date);
          if (left < 1 || left > r.lead || !matches(r, o)) continue;
          const c = byId.get(o.course_id);
          const pos = r.lead - left; // 0 = first day of the countdown
          const factor = r.ramp && r.lead > 1 ? 0.6 + (0.8 * pos) / (r.lead - 1) : 1;
          const list = (o.item.chapter_ids || []).map((id) => chById.get(id)).filter(Boolean);
          let what;
          if (o.tag.kind === 'deadline') what = `Work on ${o.title || o.tag.name}`;
          else if (list.length && left > 1 && r.lead > 1) what = list[Math.min(list.length - 1, Math.floor((pos * list.length) / (r.lead - 1)))].title;
          else if (list.length && left === 1) what = 'revise the full syllabus';
          else what = `prepare for ${o.tag.name}`;
          const name = courseName(c);
          demands.push({ key: `${r.id}:${o.key}:${d}`, pri: 1 + left / 100, minutes: Math.round((r.minutes * factor) / 5) * 5, kind: o.tag.kind === 'deadline' ? 'assignment' : 'exam',
            course_id: o.course_id, item_id: o.item_id, item_date: o.orig_date, title: name ? `${name}: ${what}` : what[0].toUpperCase() + what.slice(1) });
        }
      } else if (r.type === 'after_class') {
        const seen = new Set();
        for (const o of live) {
          if (o.date !== d || o.tag?.kind !== 'class' || !o.course_id || seen.has(o.course_id)) continue;
          seen.add(o.course_id);
          demands.push({ key: `${r.id}:${o.course_id}:${d}`, pri: 2, minutes: r.minutes, kind: 'review', course_id: o.course_id, item_id: o.item_id, item_date: o.orig_date, title: `Go over today's ${courseName(byId.get(o.course_id))} class` });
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
        const ch = cid != null ? nextChapter(cid) : null;
        demands.push({ key: `${r.id}:${d}`, pri: 3, minutes: r.minutes, kind: 'daily', course_id: c ? cid : null, title: c ? (ch ? `Read ${courseName(c)}: ${ch.title}` : `Read ${courseName(c)}`) : 'Reading time' });
      }
    }
    if (!demands.length) continue;

    let free = (study.windows || []).filter((w) => w.days.includes(wd) && w.start < w.end).map((w) => ({ a: toMin(w.start), b: toMin(w.end) })).sort((x, y) => x.a - y.a);
    if (d === today) free = subtract(free, 0, Math.ceil(toMin(now) / 5) * 5);
    for (const o of live) if (o.date === d && o.start && o.end) free = subtract(free, toMin(o.start), toMin(o.end));
    const keptToday = kept.filter((s) => s.date === d);
    let used = 0;
    const keptMin = {};
    for (const s of keptToday) {
      const len = s.start_time && s.end_time ? toMin(s.end_time) - toMin(s.start_time) : s.minutes || 0;
      if (s.rule_key) keptMin[s.rule_key] = (keptMin[s.rule_key] || 0) + len;
      if (s.skipped) continue;
      used += len;
      if (s.start_time && s.end_time) free = subtract(free, toMin(s.start_time) - study.rest, toMin(s.end_time) + study.rest);
    }

    const cap = study.cap || 1440;
    demands.sort((a, b) => a.pri - b.pri || a.key.localeCompare(b.key));
    for (const m of demands) {
      let left = m.minutes - (keptMin[m.key] || 0);
      while (left >= 5) {
        const room = Math.min(left, cap - used);
        const need = Math.min(15, room);
        const slot = room >= 5 ? free.find((s) => s.b - s.a >= need) : null;
        if (!slot) { missed.push({ date: d, title: m.title, minutes: left, reason: room < 5 ? 'cap' : 'space' }); break; }
        let len = Math.min(study.session, room, slot.b - slot.a);
        if (room - len > 0 && room - len < 15 && slot.b - slot.a >= room) len = room;
        sessions.push({ date: d, start_time: toTime(slot.a), end_time: toTime(slot.a + len), title: m.title, course_id: m.course_id ?? null, item_id: m.item_id ?? null, item_date: m.item_date ?? null, kind: m.kind, rule_key: m.key });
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
