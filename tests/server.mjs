// End-to-end check of the server. Start the app first, then: node tests/server.mjs http://localhost:3000
// Use an EMPTY database: it creates accounts and data.
import assert from 'node:assert/strict';
const BASE = process.argv[2] || 'http://localhost:3000';
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };
function person() {
  let cookie = '';
  const f = async (action, payload, extra = {}) => {
    const r = await fetch(BASE + '/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json', cookie, ...(extra.headers || {}) }, body: JSON.stringify({ action, payload, refresh: extra.refresh }) });
    const c = r.headers.get('set-cookie');
    if (c) cookie = c.split(';')[0];
    return { status: r.status, ...(await r.json()) };
  };
  f.boot = async () => (await f('boot')).data;
  return f;
}
const good = async (p, name) => { const r = await p; assert.ok(!r.error, `${name}: ${r.error}`); return r.result; };
const bad = async (p, re, name) => { const r = await p; assert.ok(r.error && re.test(r.error), `${name} should fail, got ${JSON.stringify(r).slice(0, 200)}`); };
const D = (k) => new Date(Date.now() + 6 * 3600e3 + k * 86400e3).toISOString().slice(0, 10);

const S = person(), A = person(), B = person(), C = person(), X = person();
const st = await good(X('status'), 'status');
assert.equal(st.needs_setup, true);
await bad(X('boot'), /Sign in/, 'boot without account');
if (process.env.SETUP_KEY) await bad(S('setup', { setup_key: 'wrong', name: 'Z', nickname: 'z', class_id: 'S-1', password: 'secret1' }), /setup key/, 'wrong key');
await good(S('setup', { setup_key: process.env.SETUP_KEY, name: 'Super Person', nickname: 'Super', class_id: 'S-1', password: 'secret1' }), 'setup');
await bad(X('setup', { name: 'Z', nickname: 'z', class_id: 'S-2', password: 'secret1' }), /already exists|setup key/, 'second setup');
ok('first account becomes SuperUser, and only once');

for (const [p, nick, id] of [[A, 'Asha', '27-001'], [B, 'Bijoy', '27-002'], [C, 'Chitra', '27-003']]) await good(p('signup', { name: nick + ' Rahman', nickname: nick, class_id: id, password: 'secret1' }), 'signup');
await bad(X('signup', { name: 'q', nickname: 'q', class_id: ' 27-001', password: 'secret1' }), /already exists/, 'same class ID');
await bad(X('signup', { name: 'q', nickname: 'q', class_id: '99', password: '123' }), /6 characters/, 'short password');
await bad(X('login', { class_id: '27-001', password: 'nope' }), /not right/, 'wrong password');
await good(X('login', { class_id: '27 -001', password: 'secret1' }), 'login ignores spaces');
await good(X('logout'), 'logout');
await bad(X('boot'), /Sign in/, 'signed out');
ok('sign up, sign in, sign out');

for (const a of ['super.load', 'user.save', 'course.save', 'tag.save', 'text.save', 'settings.save', 'db.unlock', 'db.sql', 'sample.load', 'field.save', 'db.export']) assert.equal((await A(a, {})).status, 403, a);
await bad(A('item.save', { semester_id: 3, tag_id: 1, title: 'x', date: D(1) }), /Only the CR/, 'student adds official entry');
await bad(A('manage.load', { semester_id: 3 }), /Only the CR/, 'student opens CR data');
await bad(A('constructor'), /out of date/, 'odd action name');
assert.equal((await S('boot', {}, { headers: { origin: 'https://evil.example' } })).status, 403);
ok('students cannot reach CR or SuperUser actions');

await good(S('sample.load'), 'sample');
let s = await S.boot();
const sem = (k) => s.semesters.find((x) => x.number === k);
assert.deepEqual(s.semesters.map((x) => x.core_count + x.major_count + x.minor_count), [5, 5, 6, 6, 6, 6, 6, 6]);
assert.deepEqual(s.tags.filter((t) => !t.owner_id).map((t) => t.name), ['Class', 'CT', 'Quiz', 'Mid', 'Presentation', 'Assignment', 'Term Paper', 'Final', 'Viva', 'Group']);
await good(A('enroll.save', { semester_id: sem(3).id }), 'A joins 3');
await good(C('enroll.save', { semester_id: sem(3).id }), 'C joins 3');
let a = await A.boot();
assert.equal(a.courses.length, 6);
assert.ok(a.items.length >= 12);
ok('eight semesters, nine tags, core courses are given');

const { courses: c5 } = await good(B('enroll.options', { semester_id: sem(5).id }), 'options');
const T = Object.fromEntries(s.tracks.map((t) => [t.name, t.id]));
const of = (t) => c5.filter((c) => c.track_id === T[t]).map((c) => c.id);
const pick = { semester_id: sem(5).id, major_track_id: T.Finance, minor_track_id: T.Marketing, major_ids: of('Finance'), minor_ids: [of('Marketing')[0]] };
await bad(B('enroll.save', { ...pick, minor_track_id: T.Finance, minor_ids: [of('Finance')[0]] }), /different/, 'minor equals major');
await bad(B('enroll.save', { ...pick, major_ids: [of('Finance')[0]] }), /Pick 2 major/, 'one major course');
await bad(B('enroll.save', { ...pick, minor_ids: [of('Accounting')[0]] }), /not offered/, 'course outside the minor');
await good(B('enroll.save', pick), 'B joins 5');
let b = await B.boot();
assert.deepEqual([b.courses.filter((c) => c.my_role === 'core').length, b.courses.filter((c) => c.my_role === 'major').length, b.courses.filter((c) => c.my_role === 'minor').length], [3, 2, 1]);
assert.ok(b.items.every((i) => b.courses.some((c) => c.id === i.course_id)), 'no classes from courses not taken');
ok('semester 5: 3 core, 2 major, 1 minor, and only their classes');

// CR
await bad(S('user.save', { id: a.me.id, role: 'cr', cr_semesters: [] }), /semester/, 'CR without semester');
await good(S('user.save', { id: a.me.id, role: 'cr', cr_semesters: [sem(3).id] }), 'appoint CR');
await bad(A('manage.load', { semester_id: sem(5).id }), /Only the CR/, 'CR of 3 opens 5');
const m = (await good(A('manage.load', { semester_id: sem(3).id }), 'manage')).manage;
const tag = (x) => s.tags.find((t) => t.name === x).id;
const fin = m.courses.find((c) => c.short === 'FIN'), mkt = m.courses.find((c) => c.short === 'MKT');
await bad(A('item.save', { semester_id: sem(3).id, tag_id: tag('CT'), course_id: of('Finance')[0], date: D(3) }), /not in this semester/, 'course from another semester');
await bad(A('item.save', { semester_id: sem(3).id, tag_id: tag('CT'), course_id: fin.id, date: D(3), start_time: '11:00', end_time: '10:00' }), /before the end/, 'times reversed');
const ct = await good(A('item.save', { semester_id: sem(3).id, tag_id: tag('Final'), course_id: fin.id, date: D(8), start_time: '10:00', end_time: '12:00', room: 'Hall', chapter_ids: m.chapters.filter((c) => c.course_id === fin.id).slice(0, 3).map((c) => c.id), link: 'drive.google.com/x' }), 'CR adds final');
await bad(A('item.save', { semester_id: sem(3).id, tag_id: tag('CT'), course_id: fin.id, date: D(3), link: 'javascript:alert(1)' }), /link/, 'unsafe link');
let c = await C.boot();
assert.ok(c.items.some((i) => i.id === ct.id));
assert.ok(c.notifications.some((x) => x.type === 'new' && /FIN Final/.test(x.title)), 'classmate is told');
assert.ok(c.notifications.some((x) => x.type === 'upcoming' && /FIN Final/.test(x.title) && x.item_id === ct.id), 'reminder made');
assert.equal((await C.boot()).notifications.length, c.notifications.length, 'reminders are not repeated');
b = await B.boot();
assert.ok(!b.items.some((i) => i.id === ct.id) && !b.notifications.some((x) => /FIN Final/.test(x.title)), 'other semester is not told');
ok('CR adds an exam; only that semester sees it and is notified');

const weekly = m.items.find((i) => i.repeat === 'weekly' && i.course_id === mkt.id);
const wd = (k) => new Date(D(k) + 'T00:00:00Z').getUTCDay();
let k = 1; while (wd(k) !== weekly.weekday) k++;
let past = -1; while (wd(past) !== weekly.weekday) past--;
await good(A('item.change', { item_id: weekly.id, date: D(k), action: 'cancel', note: 'Teacher away' }), 'cancel');
await bad(A('item.change', { item_id: weekly.id, date: D(k + 1), action: 'cancel' }), /not on this date/, 'cancel wrong day');
await good(A('item.change', { item_id: weekly.id, date: D(k + 7), action: 'change', new_date: D(k + 8), new_start: '15:00', new_end: '16:00' }), 'move');
c = await C.boot();
assert.equal(c.exceptions.filter((e) => e.item_id === weekly.id).length, 2);
await good(C('note.save', { item_id: weekly.id, date: D(past), body: 'Learned STP' }), 'note');
await good(A('log.save', { item_id: weekly.id, date: D(past), topic: 'Segmentation' }), 'topic');
await bad(C('log.save', { item_id: weekly.id, date: D(past), topic: 'x' }), /Only the CR/, 'student writes topic');
await good(A('item.save', { ...weekly, weekdays: [weekly.weekday], start_time: '08:00', end_time: '09:00', apply_from: D(0) }), 'new time from today');
c = await C.boot();
const parts = c.items.filter((i) => i.course_id === mkt.id && i.repeat === 'weekly' && i.weekday === weekly.weekday);
assert.equal(parts.length, 2);
assert.equal(parts.find((i) => i.id === weekly.id).start_time, weekly.start_time, 'old classes keep their time');
assert.equal(c.exceptions.filter((e) => e.item_id === parts.find((i) => i.id !== weekly.id).id).length, 2, 'changes move to the new class');
assert.equal(c.notes[0].body, 'Learned STP');
assert.equal(c.logs.find((l) => l.item_id === weekly.id && l.date === D(past)).topic, 'Segmentation');
assert.ok(!(await A.boot()).notes.length, 'notes are private');
ok('cancel, move, and change a weekly class without losing the past');

await bad(B('note.save', { item_id: weekly.id, date: D(past), body: 'x' }), /not in your routine/, 'note on a class of another semester');
await good(C('mytag.save', { name: 'Tuition', color: 'teal', kind: 'other' }), 'tag');
c = await C.boot();
const tu = c.tags.find((t) => t.name === 'Tuition');
const mine = await good(C('item.save', { personal: true, tag_id: tu.id, title: 'Tuition', repeat: 'weekly', weekdays: [0, 1, 2, 3, 4, 5, 6], start_time: '19:00', end_time: '20:30' }), 'personal');
a = await A.boot();
assert.ok(!a.items.some((i) => i.title === 'Tuition') && !a.tags.some((t) => t.name === 'Tuition'));
for (const p of [A, S]) await bad(p('item.delete', { id: mine.id }), /not in the routine/, 'delete someone else\'s plan');
await bad(A('item.save', { id: mine.id, tag_id: tag('CT'), title: 'hack', date: D(1) }), /not in the routine/, 'edit someone else\'s plan');
ok('personal routine and tags stay private');

// study plan
const study = { ...c.me.study, auto: true };
await good(C('study.save', { study }), 'plan on');
c = await C.boot();
const mins = (x) => +x.end_time.slice(0, 2) * 60 + +x.end_time.slice(3) - (+x.start_time.slice(0, 2) * 60 + +x.start_time.slice(3));
assert.ok(c.sessions.length > 5);
assert.ok(c.sessions.every((x) => x.start_time >= '20:30'), 'plan avoids tuition');
assert.ok(c.sessions.filter((x) => x.date === D(7) && x.item_id === ct.id).reduce((t, x) => t + mins(x), 0) > 60, 'heavier before the final');
const again = await C.boot();
assert.deepEqual(again.sessions.map((x) => x.id), c.sessions.map((x) => x.id), 'plan is stable');
const two = await Promise.all([C.boot(), C.boot(), C.boot()]);
assert.ok(two.every((x) => x.sessions.length === c.sessions.length), 'no doubles from many tabs');
const first = c.sessions.find((x) => x.date > D(0));
await good(C('session.delete', { id: first.id }), 'skip');
c = await C.boot();
assert.ok(!c.sessions.some((x) => x.date === first.date && x.rule_key === first.rule_key && x.start_time === first.start_time && x.title === first.title && x.id === first.id));
await good(A('item.change', { item_id: ct.id, date: D(8), action: 'change', new_date: D(12) }), 'final moves');
c = await C.boot();
assert.ok(!c.sessions.some((x) => x.item_id === ct.id && x.date < D(8)), 'plan follows the exam');
assert.ok(c.sessions.some((x) => x.item_id === ct.id && x.date === D(11)));
await good(C('result.save', { item_id: ct.id, date: D(12), done: true, marks: '18' }), 'done');
assert.ok(!(await C.boot()).sessions.some((x) => x.item_id === ct.id));
await good(C('result.save', { item_id: ct.id, date: D(12), done: false, marks: '' }), 'undone');
await good(C('study.plan_event', { item_id: ct.id, lead: 6, minutes: 30, label: 'FIN Final' }), 'plan one event');
assert.ok((await C.boot()).sessions.some((x) => x.item_id === ct.id && x.date === D(6)));
await bad(C('study.save', { study: { ...study, windows: [{ days: [1], start: '20:00', end: '19:00' }] } }), /before its end/, 'bad window');
ok('auto study plan: works around plans, follows moved exams, no doubles');

await good(C('todo.save', { title: 'Print report', due_date: D(1) }), 'todo');
c = await C.boot();
await bad(A('todo.save', { id: c.todos[0].id, title: 'x' }), /already removed/, 'other person\'s to-do');
await good(C('todo.save', { id: c.todos[0].id, status: 'done' }), 'done');
const pg = await good(C('page.save', { title: 'Formulas', body: '# TVM' }), 'page');
await bad(A('page.save', { id: pg.id, title: 'x', body: '' }), /already removed/, 'other person\'s page');
await good(C('progress.save', { chapter_id: c.chapters[0].id, percent: 50 }), 'progress');
await bad(B('progress.save', { chapter_id: c.chapters[0].id, percent: 50 }), /not in your courses/, 'progress elsewhere');
ok('to-dos, pages and progress are private');

await good(A('book.save', { course_id: fin.id, title: 'Gitman', main: true }), 'book');
await good(A('chapter.save', { course_id: fin.id, title: 'Leasing\nDividends' }), 'chapters');
await bad(A('book.save', { course_id: of('Finance')[0], title: 'x' }), /Only the CR/, 'book elsewhere');
await bad(C('course.details', { id: fin.id, instructor: 'x' }), /Only the CR/, 'student edits course');
await good(A('course.details', { id: fin.id, instructor: 'Dr. Karim' }), 'details');
await good(A('holiday.save', { semester_id: sem(3).id, title: 'Holiday', from_date: D(2), until_date: D(3) }), 'holiday');
await bad(A('holiday.save', { semester_id: null, title: 'All', from_date: D(2) }), /Only the CR/, 'CR holiday for all');
assert.equal((await good(A('notice.send', { semester_id: sem(3).id, title: 'Bring calculators' }), 'notice')).sent, 2);
c = await C.boot();
assert.ok(c.books.some((x) => x.title === 'Gitman') && c.chapters.some((x) => x.title === 'Dividends') && c.courses.find((x) => x.id === fin.id).instructor === 'Dr. Karim' && c.holidays.length === 1 && c.notifications.some((x) => x.title === 'Bring calculators'));
ok('CR controls books, syllabus, details, days off and notices for their semester only');

// SuperUser customising
await good(S('field.save', { form: 'routine', label: 'Seat plan', type: 'text', required: true, tag_ids: [tag('Mid')] }), 'field');
await bad(A('item.save', { semester_id: sem(3).id, tag_id: tag('Mid'), course_id: fin.id, date: D(5) }), /Seat plan is needed/, 'required custom field');
await good(A('item.save', { semester_id: sem(3).id, tag_id: tag('CT'), course_id: fin.id, date: D(5) }), 'field only for Mid');
await good(S('field.rule', { form: 'routine', key: 'room', hidden: false, required: true }), 'rule');
await bad(A('item.save', { semester_id: sem(3).id, tag_id: tag('CT'), course_id: fin.id, date: D(5) }), /marked as needed/, 'required built-in');
await good(S('field.rule', { form: 'routine', key: 'room', hidden: false, required: false }), 'rule off');
await good(S('text.save', { key: 'form.routine.room.hint', value: 'e.g. MBA 401' }), 'text');
assert.equal((await C.boot()).texts['form.routine.room.hint'], 'e.g. MBA 401');
await good(S('settings.save', { join_code: 'BBA27', app_name: 'My Khata' }), 'settings');
await bad(X('signup', { name: 'q', nickname: 'q', class_id: '99', password: 'secret1' }), /join code/, 'no code');
await good(X('signup', { name: 'q', nickname: 'q', class_id: '99', password: 'secret1', join_code: 'bba27' }), 'with code');
await bad(S('tag.delete', { id: tag('CT') }), /use this tag/, 'tag in use');
await bad(S('user.save', { id: s.me.id, role: 'student' }), /own SuperUser/, 'demote self');
ok('SuperUser changes fields, texts, settings; join code works');

// calendar feed
c = await C.boot();
const ics = await (await fetch(`${BASE}/api/calendar/${c.me.cal_token}.ics`)).text();
assert.match(ics, /BEGIN:VCALENDAR/); assert.match(ics, /SUMMARY:FIN Final/); assert.match(ics, /SUMMARY:Tuition/);
assert.equal((await fetch(`${BASE}/api/calendar/${'x'.repeat(32)}.ics`)).status, 404);
await good(C('cal.reset'), 'reset');
assert.equal((await fetch(`${BASE}/api/calendar/${c.me.cal_token}.ics`)).status, 404);
ok('calendar link works and can be replaced');

// daily reminder job
const r1 = await (await fetch(`${BASE}/api/cron`)).json(), r2 = await (await fetch(`${BASE}/api/cron`)).json();
assert.ok(r1.ok && r2.already);
await bad(C('push.on', { sub: { endpoint: 'https://169.254.169.254/x', keys: { p256dh: 'a', auth: 'b' } } }), /cannot use/, 'odd push address');
assert.ok((await good(C('push.key'), 'key')).key.length > 60);
ok('daily job runs once; push addresses are checked');

// database
assert.equal((await S('db.tables')).status, 423);
await bad(S('db.unlock', { password: 'nope' }), /not right/, 'bad unlock');
await good(S('db.unlock', { password: 'secret1' }), 'unlock');
const t = (await good(S('db.tables'), 'tables')).tables;
assert.ok(t.find((x) => x.name === 'users').rows === 5);
const u = await good(S('db.rows', { table: 'users', find: 'chitra' }), 'rows');
assert.ok(u.rows.length === 1 && u.rows[0].password_hash === 'hidden');
await bad(S('db.rows', { table: 'sessions' }), /no such table/, 'sessions hidden');
await bad(S('db.rows', { table: 'users; drop table users' }), /no such table/, 'injection');
await good(S('db.save', { table: 'users', id: u.rows[0].id, values: { nickname: 'Chi', prefs: '{"theme":"ink"}', password_hash: 'x' } }), 'edit row');
assert.deepEqual([(await C.boot()).me.nickname, (await C.boot()).me.prefs.theme], ['Chi', 'ink']);
await good(C('password.change', { current: 'secret1', password: 'secret2' }), 'hash untouched');
await bad(S('db.save', { table: 'courses', id: fin.id, values: { semester_id: '9999' } }), /database said/, 'foreign key');
await good(S('db.save', { table: 'tracks', values: { name: 'Economics' } }), 'add row');
const q1 = await good(S('db.sql', { sql: "UPDATE tracks SET name='Eco' WHERE name='Economics'; SELECT name FROM tracks WHERE name='Eco'" }), 'sql');
assert.equal(q1.rows[0].name, 'Eco');
await bad(S('db.sql', { sql: "UPDATE tracks SET name='Bad'; SELECT nope" }), /database said/, 'failed sql');
assert.ok(!(await S.boot()).tracks.some((x) => x.name === 'Bad'), 'a failed run changes nothing');
const { backup } = await good(S('db.export'), 'export');
await good(S('todo.save', { title: 'after backup' }), 'todo');
const before = await C.boot();
await good(S('db.import', { backup }), 'import');
await bad(S('boot'), /Sign in/, 'signed out after restore');
await good(C('login', { class_id: '27-003', password: 'secret2' }), 'login after restore');
const after = await C.boot();
for (const key of ['courses', 'items', 'notes', 'todos', 'sessions', 'pages', 'exceptions']) assert.equal(after[key].length, before[key].length, key);
await good(C('todo.save', { title: 'new after restore' }), 'ids continue');
ok('database: locked, masked, editable, all-or-nothing SQL, backup and restore');

await good(S('login', { class_id: 'S-1', password: 'secret1' }), 'super back');
const id = async (x) => (await good(S('super.load'), 'load')).super.users.find((z) => z.class_id === x).id;
await good(S('user.password', { id: await id('27-001'), password: 'fresh12' }), 'reset pw');
await good(A('login', { class_id: '27-001', password: 'fresh12' }), 'login with it');
await good(S('user.save', { id: await id('27-001'), disabled: true }), 'switch off');
await bad(A('boot'), /Sign in/, 'switched off');
await bad(A('login', { class_id: '27-001', password: 'fresh12' }), /switched off/, 'cannot sign in');
await good(B('login', { class_id: '27-002', password: 'secret1' }), 'B back');
await good(B('enroll.save', { semester_id: sem(3).id }), 'B moves to 3');
assert.equal((await good(B('history.load', { semester_id: sem(5).id }), 'history')).data.courses.length, 6);
await bad(C('history.load', { semester_id: sem(5).id }), /not in that semester/, 'history elsewhere');
// ---- version 2 ----
{
  const [P, Q, R, Z] = [person(), person(), person(), person()];
  for (const [p, nick, cid] of [[P, 'Puja', '28-001'], [Q, 'Quazi', '28-002'], [R, 'Rafi', '28-003'], [Z, 'Zara', '28-009']]) await good(p('signup', { name: nick + ' Khan', nickname: nick, class_id: cid, password: 'secret1', join_code: 'bba27' }), 'signup');
  for (const p of [P, Q, R]) await good(p('enroll.save', { semester_id: sem(3).id }), 'join 3');
  await good(Z('enroll.save', { ...pick }), 'Z in 5');
  const ids = {}; for (const [n, p] of [['P', P], ['Q', Q], ['R', R], ['Z', Z]]) ids[n] = (await p.boot()).me.id;
  await good(S('user.save', { id: ids.R, role: 'cr', cr_semesters: [sem(3).id] }), 'R is CR');
  const course = (k, x) => k.courses.find((y) => y.short === x);
  let p = await P.boot();

  // one viva for all courses, inside finals week
  await good(R('finals.save', { semester_id: sem(3).id, finals_from: D(9), finals_until: D(13) }), 'finals');
  await bad(P('finals.save', { semester_id: sem(3).id }), /Only the CR/, 'student sets finals');
  const viva = await good(R('item.save', { semester_id: sem(3).id, tag_id: tag('Viva'), all_courses: true, date: D(10) }), 'viva');
  p = await P.boot();
  assert.ok(p.items.find((i) => i.id === viva.id).all_courses && p.semesters.find((x) => x.id === sem(3).id).finals_from === D(9));
  assert.ok(p.notifications.some((n) => /Viva for all courses/.test(n.title)));
  assert.ok(!(await Z.boot()).items.some((i) => i.id === viva.id), 'other semester has no viva');
  ok('one viva for all courses in finals week');

  // study: types, split, syllabus spread, parts, missed, journal
  await good(P('course.type', { course_id: course(p, 'FIN').id, type: 'math' }), 'type');
  await bad(P('course.type', { course_id: of('Finance')[0], type: 'math' }), /not one of yours/, 'type elsewhere');
  await good(P('study.save', { study: { ...p.me.study, auto: true, cap: 600, windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:55' }] } }), 'plan');
  p = await P.boot();
  const FIN = course(p, 'FIN').id;
  assert.ok(p.sessions.filter((x) => x.course_id === FIN && x.kind !== 'assignment').every((x) => x.math_min > 0 && x.read_min === 0), 'math only');
  const vs = p.sessions.filter((x) => x.item_id === viva.id && x.topics.length);
  assert.ok(new Set(vs.flatMap((x) => x.topics.map((y) => y.course_id))).size === 6, 'viva plan covers six courses');
  const later = p.sessions.filter((x) => x.date > D(0))[0];
  await good(P('course.type', { course_id: later.course_id || FIN, type: 'both', share: 50 }), 'both');
  await good(P('session.save', { title: 'Both', date: D(1), start_time: '05:00', end_time: '06:00', course_id: later.course_id }), 'own');
  p = await P.boot();
  const own = p.sessions.find((x) => x.title === 'Both');
  assert.deepEqual([own.read_min, own.math_min], [30, 30]);
  await good(P('session.save', { id: own.id, read_done: true }), 'read done');
  p = await P.boot(); assert.deepEqual([p.sessions.find((x) => x.id === own.id).read_done, p.sessions.find((x) => x.id === own.id).done], [true, false]);
  await good(P('session.finish', { id: own.id, read_done: true, math_done: true, spent: 52, body: 'Solved 5 problems' }), 'finish');
  p = await P.boot(); assert.ok(p.sessions.find((x) => x.id === own.id).done && p.journal[0].spent === 52 && p.journal[0].body === 'Solved 5 problems');
  await bad(Q('session.finish', { id: own.id, spent: 1 }), /already removed/, 'finish of another person');
  await bad(Q('journal.save', { id: p.journal[0].id, body: 'x' }), /already removed/, 'journal of another person');
  await good(P('session.save', { title: 'Lost one', date: D(-1), start_time: '10:00', end_time: '11:00', course_id: FIN }), 'yesterday');
  p = await P.boot();
  const lost = p.sessions.find((x) => x.title === 'Lost one');
  assert.equal((await good(P('missed.carry', { ids: [lost.id], days: 3 }), 'carry')).minutes, 60);
  p = await P.boot();
  assert.equal(p.sessions.find((x) => x.id === lost.id).missed, 'carried');
  assert.equal(p.sessions.filter((x) => x.carry).reduce((n, x) => n + mins(x), 0), 60, 'all missed minutes come back');
  assert.equal((await good(P('missed.carry', { ids: [lost.id], days: 3 }), 'carry twice')).count, 0);
  ok('study: reading and math, finishing parts, journal, missed time carried once');

  // CR mode
  await good(R('profile.save', { prefs: { cr_mode: false } }), 'mode'); assert.equal((await R.boot()).me.prefs.cr_mode, false); await good(R('profile.save', { prefs: { cr_mode: true } }), 'mode');

  // files
  const file = { course_id: FIN, title: 'Slides', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view' };
  await good(P('file.save', file), 'private file');
  await bad(P('file.save', { ...file, shared: true }), /Only the CR/, 'student shares');
  await bad(P('file.save', { ...file, course_id: of('Finance')[0] }), /your courses/, 'file elsewhere');
  await bad(P('file.save', { ...file, url: 'javascript:alert(1)' }), /link/, 'unsafe link');
  await good(R('file.save', { ...file, title: 'Shared', shared: true, notify: true }), 'shared');
  let qd = await Q.boot();
  assert.deepEqual(qd.files.map((f) => f.title), ['Shared'], 'private files stay private');
  assert.ok(qd.notifications.some((n) => /New file/.test(n.title)));
  await bad(Q('file.delete', { id: qd.files[0].id }), /Only the person/, 'student deletes shared');
  await bad(Q('files.load', { semester_id: sem(3).id }), /your own courses/, 'student browses');
  await bad(R('files.load', { semester_id: sem(5).id }), /your own courses/, 'CR browses another semester');
  assert.ok((await good(S('files.load', {}), 'all files')).courses.length > 6, 'SuperUser sees all');
  assert.equal((await Z.boot()).files.length, 0);
  ok('files: private, shared by course, and limited to the right people');

  // announcements
  await bad(P('announce.save', { semester_id: sem(3).id, title: 'x' }), /Only the CR/, 'student announces');
  await bad(R('announce.save', { semester_id: null, title: 'x' }), /Only the CR/, 'CR to everyone');
  const an = await good(R('announce.save', { semester_id: sem(3).id, title: 'Marks sheet', body: 'See link', links: [{ label: 'Sheet', url: 'docs.google.com/spreadsheets/d/abc' }], pinned: true }), 'announce');
  await good(S('announce.save', { semester_id: null, title: 'To all' }), 'to all');
  qd = await Q.boot(); const zd = await Z.boot();
  assert.deepEqual(qd.announcements.map((x) => x.title), ['Marks sheet', 'To all']);
  assert.equal(qd.announcements[0].links[0].url, 'https://docs.google.com/spreadsheets/d/abc');
  assert.deepEqual(zd.announcements.map((x) => x.title), ['To all']);
  assert.ok(qd.notifications.some((n) => n.link === `announcements/${an.id}`));
  ok('announcements with links reach the right people');

  // groups
  const MKTc = course(qd, 'MKT').id;
  const work = await good(R('item.save', { semester_id: sem(3).id, tag_id: tag('Assignment'), course_id: MKTc, title: 'Brand report', date: D(6), group_work: true, group_size: 2 }), 'group assignment');
  const single = await good(R('item.save', { semester_id: sem(3).id, tag_id: tag('CT'), course_id: MKTc, date: D(6), group_work: true }), 'CT');
  assert.equal((await P.boot()).items.find((i) => i.id === single.id).group_work, false, 'a CT is never group work');
  const g1 = await good(P('group.save', { course_id: MKTc, item_id: work.id, max_size: 9 }), 'make');
  await bad(P('group.save', { course_id: MKTc, item_id: work.id }), /Already in Group 1/, 'second group');
  await bad(Z('group.ask', { id: g1.id }), /another course/, 'ask from another semester');
  await good(Q('group.ask', { id: g1.id }), 'ask');
  await bad(Q('group.answer', { id: g1.id, ok: true }), /already answered/, 'let yourself in');
  await good(P('group.answer', { id: g1.id, user_id: ids.Q, ok: true }), 'accept');
  await bad(R('group.ask', { id: g1.id }), /full/, 'size set by CR');
  const g2 = await good(R('group.save', { course_id: MKTc, item_id: work.id }), 'second');
  let gs = (await good(P('groups.load', {}), 'load')).groups;
  assert.deepEqual(gs.map((g) => g.number), [1, 2], 'numbers run by themselves');
  await bad(P('group.number', { id: g1.id, number: 2 }), /Only the CR/, 'student renumbers');
  await good(R('group.number', { id: g1.id, number: 2 }), 'renumber');
  gs = (await good(P('groups.load', {}), 'load')).groups;
  assert.deepEqual(gs.map((g) => [g.id, g.number]).sort((x, y) => x[0] - y[0]), [[g1.id, 2], [g2.id, 1]], 'numbers swap');
  await bad(Q('group.prep', { id: g1.id, due: D(6), start: '21:00' }), /leader/, 'member plans');
  assert.equal((await good(P('group.prep', { id: g1.id, due: D(6), nights: 3, start: '21:00', minutes: 90, parts: 'Survey\nSlides\nPractice' }), 'prep')).nights, 3);
  await good(P('group.prep', { id: g1.id, due: D(6), nights: 2, start: '21:30', minutes: 60 }), 'prep again');
  await good(P('item.save', { group_id: g1.id, tag_id: tag('Assignment'), title: 'First draft', date: D(4) }), 'group deadline');
  await bad(Q('item.save', { group_id: g1.id, tag_id: tag('Assignment'), title: 'x', date: D(4) }), /leader/, 'member adds');
  qd = await Q.boot();
  const mineG = qd.items.filter((i) => i.group_id === g1.id);
  assert.deepEqual(mineG.map((i) => i.title).sort(), ['First draft', 'Group prep 1 of 2', 'Group prep 2 of 2']);
  assert.equal(qd.tags.find((x) => x.id === mineG.find((i) => i.prep).tag_id).name, 'Group');
  assert.ok(!(await R.boot()).items.some((i) => i.group_id === g1.id), 'others do not see it');
  await bad(Q('item.delete', { id: mineG[0].id }), /leader/, 'member deletes');
  await good(Q('note.save', { item_id: mineG[0].id, date: mineG[0].date, body: 'ok' }), 'member writes a note');
  await good(P('group.leader', { id: g1.id, user_id: ids.Q }), 'hand over');
  await good(Q('group.prep', { id: g1.id, remove: true }), 'new leader removes prep');
  ok('groups: ask, accept, size, numbers, leader, shared deadlines and night prep');

  // chat
  const pull = async (x, ack = []) => good(x('chat.pull', { ack }), 'pull');
  await bad(P('chat.send', { user_id: ids.Q, uid: 'aaaaaaaa1', body: 'hi' }), /accept/, 'message before accept');
  await bad(P('chat.request', { user_id: ids.Z }), /your semester/, 'request outside semester');
  await good(P('chat.request', { user_id: ids.Q }), 'request');
  let l = (await pull(Q)).links[0];
  assert.ok(l.status === 'pending' && !l.mine);
  await bad(P('chat.answer', { id: l.id, answer: 'accept' }), /already answered/, 'accept own request');
  await bad(R('chat.answer', { id: l.id, answer: 'accept' }), /gone/, 'stranger accepts');
  await good(Q('chat.answer', { id: l.id, answer: 'accept' }), 'accept');
  await good(P('chat.send', { user_id: ids.Q, uid: 'aaaaaaaa2', body: 'Hello' }), 'send');
  await good(P('chat.send', { user_id: ids.Q, uid: 'aaaaaaaa2', body: 'Hello' }), 'send again');
  let got = await pull(Q); assert.deepEqual(got.messages.map((x) => x.body), ['Hello']);
  got = await pull(Q, got.messages.map((x) => x.id)); assert.equal(got.messages.length, 0, 'gone from the server once saved');
  assert.equal((await pull(R)).messages.length, 0);
  await good(P('chat.send', { group_id: g1.id, uid: 'bbbbbbbb1', body: 'Group hi' }), 'group');
  await bad(R('chat.send', { group_id: g1.id, uid: 'bbbbbbbb2', body: 'x' }), /not in this group/, 'outsider in group');
  assert.equal((await pull(Q)).messages[0].group_id, g1.id);
  await good(Q('chat.answer', { id: l.id, answer: 'block' }), 'block');
  await bad(P('chat.send', { user_id: ids.Q, uid: 'aaaaaaaa3', body: 'x' }), /accept/, 'after block');
  await bad(P('chat.request', { user_id: ids.Q }), /not taking/, 'request after block');
  assert.equal((await pull(P)).links.length, 0);
  await good(S('db.unlock', { password: 'secret1' }), 'unlock');
  await bad(S('db.rows', { table: 'chat_outbox' }), /no such table/, 'letters are not in the database screen');
  assert.ok(!('chat_outbox' in (await good(S('db.export'), 'export')).backup.tables));
  const bk = (await good(S('db.export'), 'export')).backup;
  await good(S('db.import', { backup: bk }), 'restore with groups');
  await good(S('login', { class_id: 'S-1', password: 'secret1' }), 'super'); await good(Q('login', { class_id: '28-002', password: 'secret1' }), 'Q');
  assert.equal((await Q.boot()).items.filter((i) => i.group_id).length, 1, 'group work survives a restore');
  await good(Q('group.remove', { id: g1.id }), 'leave');
  await good(P('login', { class_id: '28-001', password: 'secret1' }), 'P');
  assert.equal((await P.boot()).groups.find((g) => g.id === g1.id).leader_id, ids.P, 'next member leads');
  assert.ok((await (await fetch(`${BASE}/api/cron?job=now`)).json()).ok);
  await good(C('login', { class_id: '27-003', password: 'secret2' }), 'C'); await good(B('login', { class_id: '27-002', password: 'secret1' }), 'B');
  ok('chat: request first, kept only until delivered, blocking, groups, backup');
}
await good(S('sample.remove'), 'remove sample');
assert.equal((await C.boot()).courses.length, 0);
await good(C('account.delete', { password: 'secret2' }), 'delete me');
await bad(C('login', { class_id: '27-003', password: 'secret2' }), /not right/, 'gone');
for (let i = 0; i < 11; i++) await X('login', { class_id: 'S-1', password: 'guess' + i });
await bad(X('login', { class_id: 'S-1', password: 'secret1' }), /Too many/, 'guessing is stopped');
ok('password reset, switch off, earlier semesters, delete account, guess limit');
console.log(`\nAll ${n} groups passed`);
