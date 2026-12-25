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
assert.deepEqual(s.tags.filter((t) => !t.owner_id).map((t) => t.name), ['Class', 'CT', 'Quiz', 'Mid', 'Presentation', 'Assignment', 'Term Paper', 'Final', 'Viva']);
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
await good(S('sample.remove'), 'remove sample');
assert.equal((await C.boot()).courses.length, 0);
await good(C('account.delete', { password: 'secret2' }), 'delete me');
await bad(C('login', { class_id: '27-003', password: 'secret2' }), /not right/, 'gone');
for (let i = 0; i < 11; i++) await X('login', { class_id: 'S-1', password: 'guess' + i });
await bad(X('login', { class_id: 'S-1', password: 'secret1' }), /Too many/, 'guessing is stopped');
ok('password reset, switch off, earlier semesters, delete account, guess limit');
console.log(`\nAll ${n} groups passed`);
