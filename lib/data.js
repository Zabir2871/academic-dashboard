// Reads: everything one person is allowed to see, in one go.
import { addDays, expand, nowIn } from '../shared/schedule.js';
import { buildPlan, isMissed, missedMinutes } from '../shared/planner.js';
import { getSettings } from './db.js';
import { sha } from './util.js';

export const canManage = (user, semesterId) => user.role === 'super' || (user.role === 'cr' && semesterId != null && (user.cr_semesters || []).includes(semesterId));

// Core courses belong to everyone in the semester; major and minor courses only to those who picked them.
export const MY_COURSES = `SELECT c.*, COALESCE(e.role, 'core') AS my_role, COALESCE(p.study_type, c.study_type) AS my_type, COALESCE(p.read_share, 50) AS read_share, p.id IS NOT NULL AS type_chosen FROM courses c
  LEFT JOIN course_prefs p ON p.course_id=c.id AND p.user_id=$1
  LEFT JOIN enrollments e ON e.course_id=c.id AND e.user_id=$1
  WHERE c.semester_id=$2 AND (c.kind='core' OR e.id IS NOT NULL) ORDER BY c.kind='core' DESC, c.sort, c.id`;

export async function academic(q, user, semesterId = user.semester_id) {
  const courses = semesterId ? await q(MY_COURSES, [user.id, semesterId]) : [];
  const ids = courses.map((c) => c.id);
  const [items, chapters, books, holidays] = await Promise.all([
    q(`SELECT * FROM routine_items WHERE owner_id=$1 OR (owner_id IS NULL AND semester_id=$2 AND (course_id IS NULL OR course_id=ANY($3::int[])))
      OR group_id IN (SELECT group_id FROM group_members WHERE user_id=$1 AND status='member') ORDER BY id`, [user.id, semesterId, ids]),
    q('SELECT * FROM chapters WHERE course_id=ANY($1::int[]) ORDER BY course_id,sort,id', [ids]),
    q('SELECT * FROM books WHERE course_id=ANY($1::int[]) ORDER BY course_id,main DESC,sort,id', [ids]),
    q('SELECT * FROM holidays WHERE semester_id IS NULL OR semester_id=$1 ORDER BY from_date', [semesterId]),
  ]);
  const itemIds = items.map((i) => i.id);
  const [exceptions, logs, notes, results, prog] = await Promise.all([
    q('SELECT * FROM item_exceptions WHERE item_id=ANY($1::int[])', [itemIds]),
    q('SELECT item_id,date,topic,chapter_id FROM class_logs WHERE item_id=ANY($1::int[])', [itemIds]),
    q('SELECT item_id,date,body,updated_at FROM class_notes WHERE user_id=$1 AND item_id=ANY($2::int[])', [user.id, itemIds]),
    q('SELECT item_id,date,done,marks FROM results WHERE user_id=$1 AND item_id=ANY($2::int[])', [user.id, itemIds]),
    q('SELECT chapter_id,percent FROM chapter_progress WHERE user_id=$1 AND chapter_id=ANY($2::int[])', [user.id, chapters.map((c) => c.id)]),
  ]);
  return { courses, items, chapters, books, holidays, exceptions, logs, notes, results, progress: Object.fromEntries(prog.map((p) => [p.chapter_id, p.percent])) };
}

export async function refreshPlan(q, user, a, tags, semesters, settings, force = false) {
  const study = user.study;
  if (!study?.auto) return;
  const { date: today, time: now } = nowIn(settings.timezone);
  const tagById = new Map(tags.map((t) => [t.id, t]));
  const doneKeys = new Set(a.results.filter((r) => r.done).map((r) => `${r.item_id}@${r.date}`));
  const occ = expand({ ...a, semesters }, today, addDays(today, 75)).map((o) => ({ ...o, tag: tagById.get(o.tag_id) }));
  if (study.missed === 'auto') await carryMissed(q, user, today, now, study.missed_days);
  const [carries, finished] = await Promise.all([
    q('SELECT * FROM study_carry WHERE user_id=$1 AND from_date>$2 ORDER BY id', [user.id, addDays(today, -15)]),
    q('SELECT item_id,topics,done FROM study_sessions WHERE user_id=$1 AND done AND item_id IS NOT NULL AND date>=$2 ORDER BY id', [user.id, addDays(today, -60)]),
  ]);
  const kept = await q('SELECT * FROM study_sessions WHERE user_id=$1 AND date>=$2 AND (NOT auto OR done OR edited OR skipped OR (date=$2 AND start_time<=$3)) ORDER BY id', [user.id, today, now]);
  const slim = occ.map((o) => [o.key, o.date, o.start, o.end, o.tag_id, o.course_id, o.cancelled, o.title, o.item.chapter_ids, o.item.syllabus, o.item.all_courses]);
  const sig = sha(JSON.stringify([today, study, slim, [...doneKeys].sort(), a.courses.map((c) => [c.id, c.short, c.my_type, c.read_share]), carries, finished.map((f) => [f.item_id, f.topics]), a.chapters.map((c) => [c.id, c.title]), a.progress, kept.filter((k) => !k.auto || k.done || k.edited || k.skipped).map((k) => [k.id, k.date, k.start_time, k.end_time, k.done, k.skipped]), tags.map((t) => [t.id, t.kind])]));
  if (!force && sig === user.plan_sig) return;
  const { sessions, missed } = buildPlan({ study, today, now, horizon: 14, occurrences: occ, courses: a.courses, chapters: a.chapters, progress: a.progress, kept, doneKeys, finished, carries });
  await q('DELETE FROM study_sessions WHERE user_id=$1 AND date>=$2 AND auto AND NOT done AND NOT edited AND NOT skipped AND NOT (date=$2 AND start_time<=$3)', [user.id, today, now]);
  if (sessions.length) {
    const cols = ['date', 'start_time', 'end_time', 'title', 'course_id', 'item_id', 'item_date', 'kind', 'rule_key', 'read_min', 'math_min', 'topics', 'carry', 'notify'];
    await q(
      `INSERT INTO study_sessions (user_id,auto,${cols.join(',')}) SELECT $1,true,x.* FROM jsonb_to_recordset($2::jsonb) AS x(date text,start_time text,end_time text,title text,course_id int,item_id int,item_date text,kind text,rule_key text,read_min int,math_min int,topics jsonb,carry boolean,notify boolean)`,
      [user.id, JSON.stringify(sessions)]);
  }
  await q('UPDATE users SET plan_sig=$1, plan_missed=$2 WHERE id=$3', [sig, JSON.stringify(missed), user.id]);
  user.plan_missed = missed;
}

/** Moves missed study time into the next days. ids: only these sessions, or every missed one. */
export async function carryMissed(q, user, today, now, days = 3, ids = null) {
  const list = (await q('SELECT * FROM study_sessions WHERE user_id=$1 AND date>=$2 AND date<=$3 AND NOT done AND NOT skipped AND missed IS NULL', [user.id, addDays(today, -4), today])).filter((s) => isMissed(s, today, now) && (!ids || ids.includes(s.id)));
  let minutes = 0;
  for (const s of list) {
    const m = missedMinutes(s);
    minutes += m;
    if (m >= 5) await q('INSERT INTO study_carry (user_id,course_id,item_id,item_date,minutes,from_date,days,title) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [user.id, s.course_id, s.item_id, s.item_date, m, s.date < today ? today : addDays(today, 1), days, s.title.replace(/^Catch up: /, '')]);
    await q("UPDATE study_sessions SET missed='carried' WHERE id=$1", [s.id]);
  }
  return { count: list.length, minutes };
}

export const GROUPS = `SELECT g.*, COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id',u.id,'name',u.name,'nickname',u.nickname,'class_id',u.class_id,'status',m.status) ORDER BY m.id)
  FROM group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=g.id), '[]'::jsonb) AS members FROM groups g`;

/** Announcements for one person: the whole university, their semester, or one of their courses. */
export const announcementsFor = (q, semesterId, courseIds, all = false) => q(`SELECT a.*, u.nickname AS by_name FROM announcements a LEFT JOIN users u ON u.id=a.created_by
  WHERE a.semester_id IS NULL OR (a.semester_id=$1 AND (a.course_id IS NULL OR a.course_id=ANY($2::int[]) OR $3)) ORDER BY a.pinned DESC, a.created_at DESC LIMIT 60`, [semesterId, courseIds, all]);

export async function boot(db, user, { force = false } = {}) {
  const { q } = db;
  const [settings, texts, semesters, tracks, tags, fields] = await Promise.all([
    getSettings(q), q('SELECT key,value FROM ui_texts'), q('SELECT * FROM semesters ORDER BY number'), q('SELECT * FROM tracks ORDER BY sort,id'),
    q('SELECT * FROM tags WHERE owner_id IS NULL OR owner_id=$1 ORDER BY owner_id IS NOT NULL,sort,id', [user.id]), q('SELECT * FROM form_fields ORDER BY form,sort,id'),
  ]);
  const a = await academic(q, user);
  const { date: today } = nowIn(settings.timezone);
  // One lock per person, so two open tabs cannot write the plan twice.
  if (user.study?.auto) {
    await db.tx(async (tq) => {
      const [fresh] = await tq('SELECT study,plan_sig,plan_missed FROM users WHERE id=$1 FOR UPDATE', [user.id]);
      Object.assign(user, fresh);
      await refreshPlan(tq, user, a, tags, semesters, settings, force);
    });
  }
  await upcoming(q, user, a, tags, semesters, today);
  const cids = a.courses.map((c) => c.id);
  const [todos, sessions, pages, notifications, past, subs, groups, files, announcements, journal, carries] = await Promise.all([
    q('SELECT * FROM todos WHERE user_id=$1 AND (status<>\'done\' OR done_at>now()-interval \'30 days\') ORDER BY due_date NULLS LAST,id', [user.id]),
    q('SELECT * FROM study_sessions WHERE user_id=$1 AND date>=$2 AND NOT skipped ORDER BY date,start_time,id', [user.id, addDays(today, -28)]),
    q('SELECT id,course_id,title,body,updated_at FROM pages WHERE user_id=$1 ORDER BY updated_at DESC', [user.id]),
    q('SELECT id,type,title,body,item_id,item_date,link,read_at,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 60', [user.id]),
    q('SELECT semester_id FROM user_semesters WHERE user_id=$1', [user.id]),
    q('SELECT count(*)::int AS n FROM push_subs WHERE user_id=$1', [user.id]),
    q(`${GROUPS} WHERE g.id IN (SELECT group_id FROM group_members WHERE user_id=$1) ORDER BY g.id`, [user.id]),
    q('SELECT * FROM files WHERE course_id=ANY($2::int[]) AND (owner_id IS NULL OR owner_id=$1) ORDER BY course_id,owner_id NULLS FIRST,title', [user.id, cids]),
    announcementsFor(q, user.semester_id, cids),
    q('SELECT * FROM study_journal WHERE user_id=$1 ORDER BY date DESC,id DESC LIMIT 120', [user.id]),
    q('SELECT * FROM study_carry WHERE user_id=$1 AND from_date>$2', [user.id, addDays(today, -15)]),
  ]);
  return {
    me: publicUser(user), app: publicSettings(settings), texts: Object.fromEntries(texts.map((t) => [t.key, t.value])),
    semesters, tracks, tags, fields, ...a, todos, sessions, pages, notifications, groups, files, announcements, journal, carries,
    past_semesters: past.map((p) => p.semester_id), push_devices: subs[0].n, at: new Date().toISOString(),
  };
}

export const publicUser = (u) => ({
  id: u.id, name: u.name, nickname: u.nickname, class_id: u.class_id, role: u.role, cr_semesters: u.cr_semesters || [], semester_id: u.semester_id,
  major_track_id: u.major_track_id, minor_track_id: u.minor_track_id, prefs: u.prefs || {}, study: u.study, plan_missed: u.plan_missed || [], cal_token: u.cal_token,
});
export const publicSettings = (s) => ({ name: s.app_name, tz: s.timezone, week_start: s.week_start, signup_open: s.signup_open, needs_code: !!s.join_code, form_rules: s.form_rules || {}, vapid: s.vapid?.publicKey || null });

// Reminder notices for exams and deadlines, made once per reminder day.
export async function upcoming(q, user, a, tags, semesters, today) {
  const { reminderFor } = await import('./notify.js');
  const done = new Set(a.results.filter((r) => r.done).map((r) => `${r.item_id}@${r.date}`));
  const tagById = new Map(tags.map((t) => [t.id, t]));
  const courseById = new Map(a.courses.map((c) => [c.id, c]));
  const rows = [];
  for (const o of expand({ ...a, semesters }, today, addDays(today, 31))) {
    const n = !o.cancelled && !done.has(o.key) && reminderFor(o, tagById.get(o.tag_id), courseById.get(o.course_id), today);
    if (n) rows.push({ ...n, item_id: o.item_id, item_date: o.orig_date });
  }
  if (!rows.length) return [];
  return q(
    `INSERT INTO notifications (user_id,type,title,body,item_id,item_date,dedupe)
     SELECT $1,'upcoming',x.title,x.body,x.item_id,x.item_date,x.dedupe FROM jsonb_to_recordset($2::jsonb) AS x(title text,body text,item_id int,item_date text,dedupe text)
     ON CONFLICT (user_id,dedupe) DO NOTHING RETURNING *`, [user.id, JSON.stringify(rows)]);
}
