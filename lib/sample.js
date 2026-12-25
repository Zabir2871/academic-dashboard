// Example courses and routine, so the app can be tried before the real data is in.
// Every sample course is marked, and "Remove sample data" deletes them with everything under them.
import { addDays, nowIn, startOfWeek } from '../shared/schedule.js';
import { SAMPLE_OUTLINE } from '../shared/marks.js';
import { getSettings, insert } from './db.js';
import { Oops } from './util.js';

const SEM3 = [
  ['MKT 201', 'MKT', 'Marketing Management', 'pink', ['Understanding marketing', 'Consumer behaviour', 'Segmentation and targeting', 'Product and brand', 'Pricing']],
  ['MIS 201', 'MIS', 'Management Information System', 'blue', ['Information systems today', 'Databases', 'Networks and security', 'Enterprise systems', 'E-commerce']],
  ['HRM 201', 'HRM', 'Human Resource Management', 'orange', ['Job analysis', 'Recruitment', 'Training', 'Performance appraisal', 'Compensation']],
  ['FIN 202', 'FIN', 'Financial Management', 'green', ['Time value of money', 'Risk and return', 'Bond valuation', 'Stock valuation', 'Cost of capital', 'Capital budgeting']],
  ['BUS 211', 'LEB', 'Legal Environment in Business', 'brown', ['Law of contract', 'Sale of goods', 'Company law', 'Negotiable instruments']],
  ['ACT 203', 'ACT', 'Management Accounting', 'purple', ['Cost concepts', 'Job order costing', 'CVP analysis', 'Budgeting', 'Variance analysis']],
];
const SEM5 = [
  ['BUS 301', 'STAT', 'Business Statistics II', 'teal', 'core', null], ['MGT 301', 'OM', 'Operations Management', 'orange', 'core', null], ['ECO 301', 'BDE', 'Bangladesh Economy', 'brown', 'core', null],
  ['FIN 301', 'CF', 'Corporate Finance', 'green', 'either', 'Finance'], ['FIN 302', 'IPM', 'Investment and Portfolio Management', 'blue', 'either', 'Finance'],
  ['MKT 301', 'CB', 'Consumer Behaviour', 'pink', 'either', 'Marketing'], ['MKT 302', 'SBM', 'Strategic Brand Management', 'red', 'either', 'Marketing'],
  ['ACT 301', 'AIS', 'Accounting Information Systems', 'purple', 'either', 'Accounting'], ['ACT 302', 'TAX', 'Taxation', 'yellow', 'either', 'Accounting'],
];
const TOPICS = { 'Time value of money': ['Present value', 'Annuities', 'Loan amortisation'], 'Risk and return': ['Expected return', 'Beta', 'CAPM'], 'Bond valuation': ['Bond pricing', 'Yield to maturity'], 'Cost concepts': ['Fixed and variable cost', 'Relevant cost'], 'CVP analysis': ['Contribution margin', 'Break-even point'], Databases: ['Tables and keys', 'Normalisation', 'SQL basics'], 'Consumer behaviour': ['Buying process', 'Influences on buyers'], 'Product and brand': ['Brand equity', 'Product line'], Recruitment: ['Sources', 'Selection tests'] };
const SLOTS = [[0, 0, '09:00', '10:30'], [0, 3, '10:45', '12:15'], [1, 1, '09:00', '10:30'], [1, 5, '10:45', '12:15'], [1, 4, '13:30', '15:00'], [2, 2, '10:45', '12:15'], [2, 0, '13:30', '15:00'], [3, 3, '09:00', '10:30'], [3, 5, '10:45', '12:15'], [3, 1, '13:30', '15:00'], [4, 2, '09:00', '10:30'], [4, 4, '10:45', '12:15']];

export async function loadSample(db) {
  const { q } = db;
  const { date: today } = nowIn((await getSettings(q)).timezone);
  const [{ n }] = await q('SELECT count(*)::int AS n FROM courses WHERE sample');
  if (n) throw new Oops('The sample data is already in.');
  await db.tx(async (tq) => {
    const sems = Object.fromEntries((await tq('SELECT * FROM semesters')).map((s) => [s.number, s]));
    const tracks = Object.fromEntries((await tq('SELECT * FROM tracks')).map((t) => [t.name, t.id]));
    const tags = Object.fromEntries((await tq('SELECT * FROM tags WHERE owner_id IS NULL')).map((t) => [t.name, t.id]));
    if (!sems[3] || !sems[5] || !tags.Class) throw new Oops('The sample needs semesters 3 and 5 and the Class tag.');
    const from = addDays(startOfWeek(today), -21);
    const base = { created_on: from };
    const build = async (sem, list) => {
      const out = [];
      for (const [i, c] of list.entries()) {
        const chapters = Array.isArray(c[4]) ? c[4] : ['Introduction', 'Core ideas', 'Methods', 'Applications'];
        const kind = Array.isArray(c[4]) ? 'core' : c[4];
        const row = await insert(tq, 'courses', { semester_id: sem.id, code: c[0], short: c[1], title: c[2], color: c[3], kind, track_id: c[5] ? tracks[c[5]] ?? Object.values(tracks)[0] : null, credit: '3', study_type: ['FIN', 'ACT', 'CF', 'IPM', 'OM', 'TAX'].includes(c[1]) ? 'both' : c[1] === 'STAT' ? 'math' : 'theory', instructor: 'Sample instructor', room: `Room ${301 + i}`, marking: 'Attendance 10, class tests 15, mid-term 20, assignment and presentation 15, final 40', sample: true, sort: i });
        const book = await insert(tq, 'books', { course_id: row.id, title: `${c[2]} (sample textbook)`, author: 'Sample author', edition: '10th', main: true });
        const ch = [];
        for (const [j, title] of chapters.entries()) {
          const h = await insert(tq, 'chapters', { course_id: row.id, title, number: String(j + 1), book_id: book.id, sort: j });
          for (const [k, t] of (TOPICS[title] || []).entries()) await insert(tq, 'topics', { chapter_id: h.id, title: t, sort: k });
          ch.push(h);
        }
        for (const [j, { tags: names, ...x }] of SAMPLE_OUTLINE.entries()) await insert(tq, 'course_parts', { ...x, course_id: row.id, tag_ids: names.map((y) => tags[y]).filter(Boolean), sort: j });
        out.push({ ...row, ch });
      }
      return out;
    };
    const a = await build(sems[3], SEM3);
    const items = [];
    for (const [d, c, s, e] of SLOTS) items.push(await insert(tq, 'routine_items', { ...base, semester_id: sems[3].id, course_id: a[c].id, tag_id: tags.Class, repeat: 'weekly', weekday: d, start_time: s, end_time: e, room: a[c].room, from_date: from }));
    const ev = (c, tag, title, days, s, e, chs, more = {}) => insert(tq, 'routine_items', { ...base, semester_id: sems[3].id, course_id: a[c].id, tag_id: tags[tag] ?? tags.Class, title, repeat: 'once', date: addDays(today, days), start_time: s, end_time: e, room: a[c].room, chapter_ids: chs.map((i) => a[c].ch[i].id), ...more });
    await ev(3, 'CT', 'CT 2', 4, '09:00', '10:00', [1, 2], { marks: '20' });
    await ev(0, 'Assignment', 'Brand audit report', 6, '23:59', null, [3], { details: 'Submit a printed copy.', group_work: true, group_size: 5 });
    await ev(1, 'Quiz', 'Quiz on databases', 9, '13:30', '14:00', [1], { marks: '10' });
    await ev(5, 'Mid', 'Mid-term', 13, '10:00', '11:30', [0, 1, 2], { marks: '30' });
    await ev(2, 'Presentation', 'Group presentation', 16, '10:45', '12:15', [1], { group_work: true });
    await tq('UPDATE semesters SET finals_from=COALESCE(finals_from,$1), finals_until=COALESCE(finals_until,$2) WHERE id=$3', [addDays(today, 24), addDays(today, 31), sems[3].id]);
    for (const it of items) {
      const c = a.find((x) => x.id === it.course_id);
      for (let w = 0; w < 3; w++) {
        const d = addDays(from, w * 7 + it.weekday);
        if (d < today) await insert(tq, 'class_logs', { item_id: it.id, date: d, topic: `${c.ch[Math.min(w, c.ch.length - 1)].title}, with class examples`, chapter_id: c.ch[Math.min(w, c.ch.length - 1)].id });
      }
    }
    const b = await build(sems[5], SEM5);
    for (const [i, c] of b.entries()) {
      const days = [[0, 2], [1, 3], [0, 3], [1, 4], [2, 4], [1, 4], [2, 4], [1, 4], [2, 4]][i];
      const t = i < 3 ? [['09:00', '10:30'], ['09:00', '10:30'], ['10:45', '12:15']][i] : [['10:45', '12:15'], ['13:30', '15:00']][(i - 3) % 2];
      for (const d of days) await insert(tq, 'routine_items', { ...base, semester_id: sems[5].id, course_id: c.id, tag_id: tags.Class, repeat: 'weekly', weekday: d, start_time: t[0], end_time: t[1], room: c.room, from_date: from });
    }
  });
}
export const removeSample = (db) => db.q('DELETE FROM courses WHERE sample');
