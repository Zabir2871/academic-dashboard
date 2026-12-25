import test from 'node:test';
import assert from 'node:assert/strict';
import { expand, lanes, addDays, weekdayOf, nowIn, span } from '../shared/schedule.js';
import { buildPlan, carryShare, DEFAULT_STUDY, partsOf, splitTime, spread } from '../shared/planner.js';
import { makeIcs, googleUrl } from '../shared/calendar.js';

// 2026-12-27 is a Sunday
const cls = { id: 1, repeat: 'weekly', weekday: 0, start_time: '10:00', end_time: '11:30', room: '301', tag_id: 1, course_id: 1, semester_id: 3, from_date: '2026-12-01' };
const exam = { id: 2, repeat: 'once', date: '2026-12-31', start_time: '10:00', end_time: '11:00', tag_id: 2, course_id: 1, semester_id: 3, title: 'CT 1', chapter_ids: [11, 12] };
const T = { 1: { id: 1, kind: 'class', name: 'Class' }, 2: { id: 2, kind: 'exam', name: 'CT' } };
const tagged = (o) => o.map((x) => ({ ...x, tag: T[x.tag_id] }));

test('weekly item repeats on its weekday only', () => {
  const o = expand({ items: [cls] }, '2026-12-20', '2027-01-10');
  assert.deepEqual(o.map((x) => x.date), ['2026-12-20', '2026-12-27', '2027-01-03', '2027-01-10']);
  assert.ok(o.every((x) => weekdayOf(x.date) === 0));
});
test('semester dates and until date limit a weekly item', () => {
  const o = expand({ items: [{ ...cls, from_date: null }], semesters: [{ id: 3, start_date: '2026-12-25', end_date: '2027-01-05' }] }, '2026-12-01', '2027-02-01');
  assert.deepEqual(o.map((x) => x.date), ['2026-12-27', '2027-01-03']);
});
test('cancel keeps the class visible as cancelled; move changes date, time and room', () => {
  const ex = [{ item_id: 1, date: '2026-12-27', action: 'cancel' }, { item_id: 1, date: '2027-01-03', action: 'change', new_date: '2027-01-05', new_start: '14:00', new_end: '15:30', new_room: '402' }];
  const o = expand({ items: [cls], exceptions: ex }, '2026-12-27', '2027-01-09');
  assert.equal(o[0].cancelled, true);
  assert.deepEqual([o[1].date, o[1].start, o[1].room, o[1].changed, o[1].orig_date], ['2027-01-05', '14:00', '402', true, '2027-01-03']);
  // seen from a window that does not contain the original date
  const w = expand({ items: [cls], exceptions: ex }, '2027-01-05', '2027-01-05');
  assert.equal(w.length, 1);
  // and gone from its original day
  assert.equal(expand({ items: [cls], exceptions: ex }, '2027-01-03', '2027-01-03').length, 0);
});
test('off days hide official classes, not personal ones', () => {
  const h = [{ semester_id: null, from_date: '2026-12-26', until_date: '2026-12-28' }];
  const mine = { ...cls, id: 9, owner_id: 5, semester_id: null };
  const o = expand({ items: [cls, mine], holidays: h }, '2026-12-26', '2026-12-28');
  assert.deepEqual(o.map((x) => x.item_id), [9]);
});

const run = (over = {}, study = {}) => buildPlan({
  study: { ...DEFAULT_STUDY, ...study }, today: '2026-12-27', now: '08:00', horizon: 7,
  occurrences: tagged(expand({ items: [cls, exam] }, '2026-12-27', '2027-03-01')),
  courses: [{ id: 1, short: 'FIN' }, { id: 2, short: 'MKT' }],
  chapters: [{ id: 11, course_id: 1, title: 'Risk' }, { id: 12, course_id: 1, title: 'Bonds' }], ...over,
});
test('plan: 4-day countdown, extra on the eve, nothing for the exam after it', () => {
  const { sessions } = run();
  const byDay = (d) => sessions.filter((s) => s.date === d && s.kind === 'exam').reduce((n, s) => n + (+s.end_time.slice(0, 2) * 60 + +s.end_time.slice(3)) - (+s.start_time.slice(0, 2) * 60 + +s.start_time.slice(3)), 0);
  assert.equal(byDay('2026-12-27'), 35);
  assert.ok(byDay('2026-12-29') > byDay('2026-12-28'));
  assert.equal(byDay('2026-12-30'), 85 + 60);
  assert.equal(byDay('2026-12-31'), 0);
  assert.ok(sessions.some((s) => s.title === 'FIN: Risk') && sessions.some((s) => s.title === 'FIN: Bonds'));
});
test('plan: sessions stay in the window, never overlap, respect the daily limit', () => {
  const { sessions } = run({}, { cap: 120 });
  for (const s of sessions) assert.ok(s.start_time >= '19:00' && s.end_time <= '22:30' && s.start_time < s.end_time);
  for (let i = 1; i < sessions.length; i++) if (sessions[i].date === sessions[i - 1].date) assert.ok(sessions[i].start_time >= sessions[i - 1].end_time);
  const eve = sessions.filter((s) => s.date === '2026-12-30');
  assert.ok(eve.every((s) => s.kind === 'exam'), 'exam work wins over daily reading when time is short');
});
test('plan: works around a personal event, and reports what does not fit', () => {
  const tuition = { id: 7, owner_id: 1, repeat: 'once', date: '2026-12-28', start_time: '19:00', end_time: '22:00', tag_id: 1 };
  const r = run({ occurrences: tagged(expand({ items: [exam, tuition] }, '2026-12-27', '2027-03-01')) });
  assert.ok(r.sessions.filter((s) => s.date === '2026-12-28').every((s) => s.start_time >= '22:00'));
  assert.ok(r.missed.some((m) => m.date === '2026-12-28' && m.reason === 'space'));
});
test('plan: finished and skipped sessions are not planned again', () => {
  const first = run().sessions.filter((s) => s.date === '2026-12-27');
  const again = run({ kept: first.map((s, i) => ({ ...s, done: i === 0, skipped: i > 0 })) }).sessions.filter((s) => s.date === '2026-12-27');
  assert.equal(again.length, 0);
});
test('plan: a plan for one exam replaces the general countdown for it', () => {
  const own = { id: 'e2', type: 'before', on: true, minutes: 30, lead: 6, item_id: 2, tags: 'exam' };
  const day = run({}, { rules: [...DEFAULT_STUDY.rules, own] }).sessions.filter((s) => s.date === '2026-12-28' && s.kind === 'exam');
  assert.deepEqual(day.map((s) => s.rule_key.split(':')[0]), ['e2']);
});
const viva = { id: 30, repeat: 'once', date: '2027-01-02', tag_id: 2, all_courses: true, course_id: null, semester_id: 3, title: 'Viva' };
const only = (lead, minutes = 60) => ({ cap: 600, windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '22:00' }], rules: [{ id: 'b', type: 'before', on: true, minutes, lead, tags: 'exam' }] });
test('plan: every chapter of an exam is spread over the days, the eve is revision', () => {
  const ch = Array.from({ length: 7 }, (_, i) => ({ id: 100 + i, course_id: 1, title: 'Ch ' + (i + 1) }));
  const e = { ...exam, chapter_ids: ch.map((c) => c.id), syllabus: 'Class notes\nCase study' };
  const { sessions } = run({ occurrences: tagged(expand({ items: [e] }, '2026-12-27', '2027-03-01')), chapters: ch }, only(4));
  const got = sessions.flatMap((s) => s.topics.map((t) => t.title));
  assert.deepEqual([...new Set(got)].sort(), [...ch.map((c) => c.title), 'Case study', 'Class notes'].sort());
  assert.ok(sessions.filter((s) => s.date === '2026-12-30').every((s) => /revise everything/.test(s.title)));
  assert.ok(['2026-12-27', '2026-12-28', '2026-12-29'].every((d) => sessions.some((s) => s.date === d && s.topics.length === 3 || s.topics.length)));
});
test('plan: chapters already done leave the plan, missed ones move to later days', () => {
  const ch = Array.from({ length: 3 }, (_, i) => ({ id: 100 + i, course_id: 1, title: 'Ch ' + (i + 1) }));
  const occ = tagged(expand({ items: [{ ...exam, chapter_ids: [100, 101, 102] }] }, '2026-12-27', '2027-03-01'));
  const day2 = { today: '2026-12-28', occurrences: occ, chapters: ch };
  const done = run({ ...day2, finished: [{ done: true, item_id: 2, topics: [{ id: 100 }] }] }, only(4)).sessions.flatMap((s) => s.topics.map((t) => t.id));
  assert.deepEqual([...new Set(done)].sort(), [101, 102]);
  const missedIt = run(day2, only(4)).sessions.flatMap((s) => s.topics.map((t) => t.id));
  assert.deepEqual([...new Set(missedIt)].sort(), [100, 101, 102]);
});
test('plan: one viva for all courses covers every course', () => {
  const { sessions } = run({ occurrences: tagged(expand({ items: [viva] }, '2026-12-27', '2027-03-01')) }, only(6));
  assert.deepEqual([...new Set(sessions.flatMap((s) => s.topics.map((t) => t.course_id)))].sort(), [1, 2]);
});
test('plan: reading and math split by the kind of course', () => {
  assert.deepEqual(splitTime(50, 'both', 40), { read_min: 20, math_min: 30 });
  assert.deepEqual(splitTime(50, 'math'), { read_min: 0, math_min: 50 });
  assert.deepEqual(splitTime(50), { read_min: 50, math_min: 0 });
  const { sessions } = run({ courses: [{ id: 1, short: 'FIN', my_type: 'both', read_share: 50 }] });
  for (const s of sessions) assert.equal(s.read_min + s.math_min, partsOf(s).reduce((n, p) => n + p.min, 0));
  assert.ok(sessions.some((s) => s.read_min && s.math_min));
});
test('plan: missed time is added to the next days, most on the first', () => {
  assert.deepEqual(carryShare(60, 3), [30, 20, 10]);
  assert.equal(carryShare(35, 4).reduce((a, b) => a + b), 35);
  const { sessions } = run({ carries: [{ minutes: 60, days: 3, from_date: '2026-12-27', course_id: 1, title: 'FIN: Risk' }] });
  const m = sessions.filter((s) => s.carry);
  assert.ok(m.length >= 3 && m.every((s) => s.title === 'Catch up: FIN: Risk'));
  assert.equal(run({ carries: [{ minutes: 60, days: 3, from_date: '2026-12-31', item_id: 2, item_date: '2026-12-31', course_id: 1, title: 'x' }] }).sessions.filter((s) => s.carry).length, 0, 'nothing after the exam');
});
test('spread shares lists evenly', () => {
  assert.deepEqual(spread([1, 2, 3, 4, 5], 3).flat(), [1, 2, 3, 4, 5]);
  assert.deepEqual(spread(['a', 'b'], 4), [['a'], ['a'], ['b'], ['b']]);
});
test('entries at the same time are laid side by side', () => {
  const l = lanes([{ a: 540, b: 630 }, { a: 540, b: 630 }, { a: 570, b: 600 }, { a: 700, b: 760 }]);
  assert.deepEqual(l.map((x) => [x.lane, x.of]), [[0, 3], [1, 3], [2, 3], [0, 1]]);
});
test('plan: cancelled or completed exams create no work', () => {
  assert.equal(run({ doneKeys: new Set(['2@2026-12-31']) }).sessions.filter((s) => s.kind === 'exam').length, 0);
  assert.equal(run({ occurrences: tagged(expand({ items: [{ ...exam, cancelled: true }] }, '2026-12-27', '2027-03-01')) }).sessions.filter((s) => s.kind === 'exam').length, 0);
});
test('calendar output is in UTC and escaped', () => {
  const ics = makeIcs([{ uid: 'a', title: 'FIN, CT 1', date: '2026-12-31', start: '10:00', end: '11:00', alarms: [60] }]);
  assert.match(ics, /DTSTART:20261231T040000Z/);
  assert.match(ics, /SUMMARY:FIN\\, CT 1/);
  assert.match(ics, /TRIGGER:-PT60M/);
  assert.match(googleUrl({ title: 'x', date: '2026-12-31' }, 'Asia/Dhaka'), /20261231%2F20270101/);
});
test('Dhaka clock and labels', () => {
  assert.deepEqual(nowIn('Asia/Dhaka', new Date('2026-12-25T19:30:00Z')), { date: '2026-12-26', time: '01:30' });
  assert.equal(span('10:00', '11:30'), '10:00 to 11:30 am');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
