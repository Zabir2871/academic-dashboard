// All marks and attendance calculations. Pure functions, used by the Marks page and by the planner.

export const DEFAULT_GRADES = [
  { min: 80, letter: 'A+', point: 4 }, { min: 75, letter: 'A', point: 3.75 }, { min: 70, letter: 'A-', point: 3.5 }, { min: 65, letter: 'B+', point: 3.25 }, { min: 60, letter: 'B', point: 3 },
  { min: 55, letter: 'B-', point: 2.75 }, { min: 50, letter: 'C+', point: 2.5 }, { min: 45, letter: 'C', point: 2.25 }, { min: 40, letter: 'D', point: 2 }, { min: 0, letter: 'F', point: 0 },
];
/** A usual outline to start from: 60 marks during the semester and 40 in the final. */
export const SAMPLE_OUTLINE = [
  { name: 'Attendance', marks: 10, kind: 'attendance', tags: [] }, { name: 'Class tests', marks: 15, kind: 'marks', tags: ['CT', 'Quiz'], planned: 3, keep: 2 }, { name: 'Mid-term', marks: 20, kind: 'marks', tags: ['Mid'] },
  { name: 'Assignment and presentation', marks: 15, kind: 'marks', tags: ['Assignment', 'Term Paper', 'Presentation'] }, { name: 'Final exam', marks: 40, kind: 'final', tags: ['Final'] },
];

export function num(v) {
  const m = String(v ?? '').replace(',', '.').match(/-?\d+(\.\d+)?/);
  const n = m ? Number(m[0]) : NaN;
  return Number.isFinite(n) ? n : null;
}
export const round1 = (n) => Math.round(n * 10) / 10;
const upHalf = (n) => Math.ceil(n * 2 - 1e-9) / 2; // needed marks are rounded up to the next half
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

/** How many of the remaining classes someone has to attend to sit for the final. */
export function attendance({ planned = 28, held = 0, attended = 0, min = 75 }) {
  const total = Math.max(planned || 0, held);
  const need = Math.ceil((total * min) / 100 - 1e-9);
  const left = total - held;
  const must = Math.max(0, need - attended);
  const canMiss = left - must;
  return { total, need, held, attended, left, must, canMiss, percent: held ? round1((attended / held) * 100) : null, state: must === 0 ? 'safe' : must > left ? 'impossible' : canMiss <= 1 ? 'tight' : 'ok' };
}

/** The part of the outline an exam or assignment counts towards. */
export function partOf(item, parts) {
  if (item.part_id) return parts.find((p) => p.id === item.part_id) || null;
  return parts.find((p) => p.kind !== 'attendance' && (p.tag_ids || []).includes(item.tag_id)) || null;
}

/**
 * One part of the outline.
 * events: [{key, item, title, got, total}]. An event weighs as much as its own marks. With "best 2 of 3" only the best ones count.
 */
export function partResult(part, events, { entered = null, expected = 70, att = null } = {}) {
  const marks = part.marks;
  if (entered !== null && entered !== undefined) return { part, events, earned: clamp(entered, 0, marks), open: 0, projected: clamp(entered, 0, marks), entered: true, known: true, dropped: new Set() };
  if (part.kind === 'attendance') {
    if (!att?.held) return { part, events: [], earned: 0, open: marks, projected: (marks * expected) / 100, known: false, dropped: new Set() };
    const v = (marks * att.attended) / att.held;
    return { part, events: [], earned: v, open: 0, projected: v, known: true, estimate: true, dropped: new Set() };
  }
  const scored = events.filter((e) => e.got !== null && e.total > 0).map((e) => ({ ...e, frac: clamp(e.got / e.total, 0, 1) }));
  const keep = part.keep || 0;
  const race = keep ? scored.filter((e) => e.item.best_count !== false).sort((a, b) => b.frac - a.frac || b.total - a.total) : [];
  const always = keep ? scored.filter((e) => e.item.best_count === false) : scored;
  const kept = [...always, ...race.slice(0, keep)];
  const dropped = new Set(race.slice(keep).map((e) => e.key));
  const fixed = events.filter((e) => e.item.best_count === false).length;
  const wanted = Math.max(1, keep ? keep + fixed : Math.max(part.planned || 0, events.length));
  const have = Math.min(wanted, kept.length);
  const sum = kept.reduce((n, e) => n + e.total, 0);
  const f = sum ? kept.reduce((n, e) => n + e.frac * e.total, 0) / sum : 0;
  const share = have / wanted;
  const earned = marks * share * f;
  const open = marks * (1 - share);
  return { part, events, earned, open, projected: earned + (open * expected) / 100, known: have > 0, done: have >= wanted, dropped, have, wanted, frac: have ? f : null };
}

/** Everything for one course. entered: {part_id: marks}. expected: % assumed for work that has no marks yet. */
export function courseResult({ parts = [], events = [], entered = {}, expected = null, finalExpected = null, att = null, grades = DEFAULT_GRADES }) {
  const inner = parts.filter((p) => p.kind !== 'final');
  const finals = parts.filter((p) => p.kind === 'final');
  const mine = (p) => events.filter((e) => partOf(e.item, parts)?.id === p.id);
  const first = inner.map((p) => partResult(p, mine(p), { entered: entered[p.id] ?? null, expected: 0, att }));
  const seen = first.reduce((n, r) => n + (r.known ? r.part.marks - r.open : 0), 0);
  const average = seen ? round1((first.reduce((n, r) => n + (r.known ? r.earned : 0), 0) / seen) * 100) : null;
  const guess = expected ?? average ?? 70;
  const rows = inner.map((p) => partResult(p, mine(p), { entered: entered[p.id] ?? null, expected: guess, att }));
  const innerMarks = inner.reduce((n, p) => n + p.marks, 0);
  const finalMarks = finals.length ? finals.reduce((n, p) => n + p.marks, 0) : Math.max(0, 100 - innerMarks);
  const finalRows = finals.map((p) => partResult(p, mine(p), { entered: entered[p.id] ?? null, expected: finalExpected ?? guess, att }));
  const earned = rows.reduce((n, r) => n + r.earned, 0);
  const open = rows.reduce((n, r) => n + r.open, 0);
  const projected = rows.reduce((n, r) => n + r.projected, 0);
  const finalDone = finalRows.length > 0 && finalRows.every((r) => r.open === 0);
  const finalScore = finalRows.length ? finalRows.reduce((n, r) => n + r.projected, 0) : (finalMarks * (finalExpected ?? guess)) / 100;
  const total = projected + finalScore;
  const needs = grades.filter((g) => g.point > 0).map((g) => {
    const need = g.min - projected;
    return { ...g, need: need <= 0 ? 0 : upHalf(need), pct: finalMarks ? Math.ceil((Math.max(0, need) / finalMarks) * 100 - 1e-9) : need > 0 ? 999 : 0, state: need <= 0 ? 'secured' : upHalf(need) > finalMarks ? 'impossible' : 'needed' };
  });
  return { rows, finalRows, innerMarks, finalMarks, earned, open, projected, average, guess, finalDone, finalScore, total, grade: gradeOf(total, grades), needs, low: earned, high: earned + open };
}
export const gradeOf = (total, grades = DEFAULT_GRADES) => [...grades].sort((a, b) => b.min - a.min).find((g) => total + 1e-9 >= g.min) || grades.at(-1);

/** Grade point average weighted by credit. */
export function gpa(list) {
  const l = list.filter((x) => x.credit > 0 && x.point !== null && x.point !== undefined);
  const credit = l.reduce((n, x) => n + x.credit, 0);
  return credit ? { credit, value: Math.round((l.reduce((n, x) => n + x.credit * x.point, 0) / credit) * 100) / 100 } : null;
}

/** How much study a course needs to reach its target grade: 1 (little) to 5 (most). */
export function neediness(res, letter) {
  const g = res.needs.find((x) => x.letter === letter) || res.needs[2] || res.needs[0];
  if (!g) return null;
  const p = g.pct;
  return { grade: g, pct: p, weight: res.finalDone ? 1 : p <= 40 ? 1 : p <= 55 ? 2 : p <= 70 ? 3 : p <= 85 ? 4 : 5 };
}

/** About how many of the 100 marks of a course one event decides. */
export function eventWorth(item, parts, items) {
  const p = partOf(item, parts);
  if (!p || p.kind === 'attendance') return null;
  const mates = items.filter((i) => !i.cancelled && partOf(i, parts)?.id === p.id);
  if (p.keep && item.best_count !== false) return round1(p.marks / Math.max(p.keep, 1));
  const own = num(item.marks);
  const totals = mates.map((i) => num(i.marks));
  const count = Math.max(p.planned || 0, mates.length, 1);
  if (own === null || totals.some((x) => x === null) || count > mates.length) return round1(p.marks / count);
  return round1((p.marks * own) / (totals.reduce((a, b) => a + b, 0) || own));
}

/** "14", "14/20" or 14 with a separate total. An event without a total of its own uses the marks written in the routine. */
export function scoreOf(result, item) {
  const text = String(result?.marks ?? '');
  const inline = text.match(/\/\s*(\d+(?:\.\d+)?)/);
  return { got: num(text), total: num(result?.out_of) ?? (inline ? Number(inline[1]) : null) ?? num(item?.marks) };
}
/** {item_id: about how many of the 100 marks it decides} for every exam and assignment of the given courses. */
export function worthMap(items, parts) {
  const out = {};
  const byCourse = new Map();
  for (const p of parts) { if (!byCourse.has(p.course_id)) byCourse.set(p.course_id, []); byCourse.get(p.course_id).push(p); }
  for (const [cid, list] of byCourse) {
    const mine = items.filter((i) => i.course_id === cid && !i.owner_id && i.repeat !== 'weekly');
    for (const i of mine) { const w = eventWorth(i, list, mine); if (w) out[i.id] = w; }
  }
  return out;
}
