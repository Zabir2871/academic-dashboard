import { insert, update, getSettings } from '../db.js';
import { nowIn } from '../../shared/schedule.js';
import { DEFAULT_STUDY, STUDY_TYPES, lengthOf, partsOf, planActive, splitTime } from '../../shared/planner.js';
import { MY_COURSES, academic, carryMissed, syncChapter } from '../data.js';
import { Oops, clamp, color, date, int, ints, need, oneOf, str, time } from '../util.js';

// An item the person can see: their own, or an official one from a semester they belong(ed) to.
export async function visibleItem(q, user, id) {
  const [i] = await q('SELECT * FROM routine_items WHERE id=$1', [int(id)]);
  if (!i) throw new Oops('That is not in the routine any more.', 404);
  if (i.owner_id === user.id || user.role === 'super') return i;
  if (i.owner_id) throw new Oops('That is not in the routine any more.', 404);
  if (i.group_id) {
    const [m] = await q("SELECT 1 AS x FROM group_members WHERE group_id=$1 AND user_id=$2 AND status='member'", [i.group_id, user.id]);
    if (!m) throw new Oops('That is not in your routine.', 403);
    return i;
  }
  if ((user.cr_semesters || []).includes(i.semester_id) && user.role === 'cr') return i;
  const [ok] = await q(`SELECT 1 AS x FROM user_semesters s LEFT JOIN courses c ON c.id=$3 WHERE s.user_id=$1 AND s.semester_id=$2
    AND ($3::int IS NULL OR c.kind='core' OR EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id=$1 AND e.course_id=$3))`, [user.id, i.semester_id, i.course_id]);
  if (!ok) throw new Oops('That is not in your routine.', 403);
  return i;
}
async function myCourse(q, user, id) {
  const cid = int(id);
  if (cid === null) return null;
  const [c] = await q('SELECT c.id FROM courses c JOIN user_semesters s ON s.semester_id=c.semester_id AND s.user_id=$1 WHERE c.id=$2', [user.id, cid]);
  return c ? cid : null;
}
const own = async (q, table, user, id) => {
  const [r] = await q(`SELECT * FROM ${table} WHERE id=$1 AND user_id=$2`, [int(id), user.id]);
  if (!r) throw new Oops('That was already removed.', 404);
  return r;
};

const weight = (v) => clamp(v, 1, 5, 3);
/** A plan from the plan builder: chosen courses, chapters and topics with their weights, on its own days and hours. */
function cleanPlan(r, days) {
  const from = date(r.from); const until = date(r.until); const start = time(r.start); const end = time(r.end);
  if (!from || !until || from > until) throw new Oops('Pick a first day that is before the last day.');
  if (!start || !end || start >= end) throw new Oops('Pick study hours with a start before the end.');
  const d = days(r.days);
  if (!d.length) throw new Oops('Pick at least one day of the week.');
  const courses = (Array.isArray(r.courses) ? r.courses : []).slice(0, 12).filter((c) => int(c?.id) !== null).map((c) => ({
    id: int(c.id), weight: weight(c.weight), type: oneOf(c.type, STUDY_TYPES.map((x) => x[0]), 'theory'), share: clamp(c.share, 10, 90, 50),
    chapters: (Array.isArray(c.chapters) ? c.chapters : []).slice(0, 80).filter((h) => int(h?.id) !== null).map((h) => ({ id: int(h.id), weight: weight(h.weight), topics: Array.isArray(h.topics) ? ints(h.topics, 200) : null })),
  }));
  if (!courses.length) throw new Oops('Pick at least one course.');
  return { name: str(r.name, 60), from, until, start, end, days: d, order: oneOf(r.order, ['mix', 'order'], 'mix'), courses };
}

export function cleanStudy(s) {
  const days = (d) => ints(d).filter((x) => x >= 0 && x <= 6);
  return {
    auto: !!s.auto, by_marks: s.by_marks !== false,
    session: clamp(s.session, 15, 180, 50), rest: clamp(s.rest, 0, 60, 10), cap: clamp(s.cap, 15, 900, 210), missed: oneOf(s.missed, ['ask', 'auto', 'drop'], 'ask'), missed_days: clamp(s.missed_days, 1, 14, 3),
    windows: (Array.isArray(s.windows) ? s.windows : []).slice(0, 12).map((w) => ({ days: days(w.days), start: time(w.start), end: time(w.end) })).filter((w) => {
      if (!w.start || !w.end || w.start >= w.end) throw new Oops('Each study window needs a start time that is before its end time.');
      return w.days.length;
    }),
    rules: (Array.isArray(s.rules) ? s.rules : []).slice(0, 30).map((r, i) => {
      const type = oneOf(r.type, ['daily', 'before', 'tomorrow', 'after_class', 'plan'], null);
      if (!type) return null;
      const x = { id: str(r.id, 20).replace(/[^a-z0-9]/gi, '') || `r${i}${Date.now().toString(36)}`, type, on: !!r.on, minutes: clamp(r.minutes, 5, 600, 60), notify: r.notify !== false };
      if (type === 'daily') { x.days = days(r.days); x.focus = int(r.focus) ?? oneOf(r.focus, ['rotate', 'weak', 'tomorrow'], 'rotate'); }
      if (type === 'plan') Object.assign(x, cleanPlan(r, days));
      if (type === 'before') { x.lead = clamp(r.lead, 1, 45, 4); x.ramp = !!r.ramp; }
      if (type === 'before' || type === 'tomorrow') {
        x.tags = Array.isArray(r.tags) ? ints(r.tags) : oneOf(r.tags, ['exam', 'deadline'], 'exam');
        if (int(r.item_id) !== null) { x.item_id = int(r.item_id); x.label = str(r.label, 120); }
      }
      return x;
    }).filter(Boolean),
  };
}

export const student = {
  async 'note.save'({ q, user }, p) {
    const i = await visibleItem(q, user, p.item_id);
    const d = date(p.date);
    if (!d) throw new Oops('That class has no date.');
    const body = str(p.body, 20000);
    if (!body) { await q('DELETE FROM class_notes WHERE user_id=$1 AND item_id=$2 AND date=$3', [user.id, i.id, d]); return; }
    await q('INSERT INTO class_notes (user_id,item_id,date,body) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id,item_id,date) DO UPDATE SET body=EXCLUDED.body, updated_at=now()', [user.id, i.id, d, body]);
  },
  async 'result.save'({ q, user }, p) {
    const i = await visibleItem(q, user, p.item_id);
    const d = date(p.date);
    if (!d) throw new Oops('That event has no date.');
    await q('INSERT INTO results (user_id,item_id,date,done,marks,out_of) VALUES ($1,$2,$3,$4,$5,COALESCE($6,\'\')) ON CONFLICT (user_id,item_id,date) DO UPDATE SET done=EXCLUDED.done, marks=EXCLUDED.marks, out_of=COALESCE($6,results.out_of)', [user.id, i.id, d, !!p.done, str(p.marks, 20), 'out_of' in p ? str(p.out_of, 10) : null]);
  },
  async 'progress.save'({ q, user }, p) {
    const [c] = await q('SELECT c.id FROM chapters c JOIN courses k ON k.id=c.course_id JOIN user_semesters s ON s.semester_id=k.semester_id AND s.user_id=$1 WHERE c.id=$2', [user.id, int(p.chapter_id)]);
    if (!c) throw new Oops('That chapter is not in your courses.', 404);
    const percent = clamp(p.percent, 0, 100, 0);
    // A chapter with topics is finished or cleared as a whole; its topics follow.
    const topics = await q('SELECT id FROM topics WHERE chapter_id=$1', [c.id]);
    if (topics.length) {
      if (percent >= 100) await q('INSERT INTO topic_progress (user_id,topic_id) SELECT $1,id FROM topics WHERE chapter_id=$2 ON CONFLICT DO NOTHING', [user.id, c.id]);
      else await q('DELETE FROM topic_progress WHERE user_id=$1 AND topic_id IN (SELECT id FROM topics WHERE chapter_id=$2)', [user.id, c.id]);
      return syncChapter(q, c.id, user.id);
    }
    await q('INSERT INTO chapter_progress (user_id,chapter_id,percent) VALUES ($1,$2,$3) ON CONFLICT (user_id,chapter_id) DO UPDATE SET percent=EXCLUDED.percent', [user.id, c.id, percent]);
  },
  async 'topic.done'({ q, user }, p) {
    const [t] = await q('SELECT t.id,t.chapter_id FROM topics t JOIN chapters h ON h.id=t.chapter_id JOIN courses k ON k.id=h.course_id JOIN user_semesters s ON s.semester_id=k.semester_id AND s.user_id=$1 WHERE t.id=$2', [user.id, int(p.id)]);
    if (!t) throw new Oops('That topic is not in your courses.', 404);
    if (p.done) await q('INSERT INTO topic_progress (user_id,topic_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [user.id, t.id]);
    else await q('DELETE FROM topic_progress WHERE user_id=$1 AND topic_id=$2', [user.id, t.id]);
    await syncChapter(q, t.chapter_id, user.id);
  },
  // ---- marks ----
  /** Marks for a whole part of the outline, typed in directly. Empty removes them. */
  async 'part.mark'({ q, user }, p) {
    const [x] = await q('SELECT p.id,p.marks,p.course_id FROM course_parts p WHERE p.id=$1', [int(p.part_id)]);
    if (!x || !(await myCourse(q, user, x.course_id))) throw new Oops('That is not in your courses.', 404);
    if (p.obtained === null || p.obtained === '' || p.obtained === undefined) { await q('DELETE FROM part_marks WHERE user_id=$1 AND part_id=$2', [user.id, x.id]); return; }
    const n = Number(p.obtained);
    if (!Number.isFinite(n) || n < 0 || n > x.marks) throw new Oops(`Type a number from 0 to ${x.marks}.`);
    await q('INSERT INTO part_marks (user_id,part_id,obtained) VALUES ($1,$2,$3) ON CONFLICT (user_id,part_id) DO UPDATE SET obtained=EXCLUDED.obtained', [user.id, x.id, n]);
  },
  /** Weight in the study plan, attendance so far, target grade, expected percentages. */
  async 'course.prefs'({ q, user }, p) {
    const id = await myCourse(q, user, p.course_id);
    if (!id) throw new Oops('That course is not one of yours.', 404);
    const row = {};
    const count = (v) => (int(v) === null ? null : clamp(v, 0, 200, 0));
    if ('weight' in p) row.weight = weight(p.weight);
    if ('att_held' in p) {
      Object.assign(row, { att_held: count(p.att_held), att_attended: count(p.att_attended), att_on: date(p.att_on) });
      if (row.att_held === null) Object.assign(row, { att_attended: null, att_on: null });
      else if ((row.att_attended ?? 0) > row.att_held) throw new Oops('You cannot have attended more classes than were held.');
      else row.att_attended ??= 0;
    }
    if ('target' in p) row.target = str(p.target, 4) || null;
    for (const k of ['expect', 'final_expect']) if (k in p) row[k] = int(p[k]) === null ? null : clamp(p[k], 0, 100, 70);
    if (!Object.keys(row).length) return;
    const [x] = await q("INSERT INTO course_prefs (user_id,course_id,study_type,type_set) SELECT $1,id,study_type,false FROM courses WHERE id=$2 ON CONFLICT (user_id,course_id) DO UPDATE SET course_id=EXCLUDED.course_id RETURNING id", [user.id, id]);
    await update(q, 'course_prefs', x.id, row);
  },
  async 'todo.save'({ q, user }, p) {
    const row = {};
    const old = p.id ? await own(q, 'todos', user, p.id) : null;
    if (!old || 'title' in p) row.title = need(p.title, 'A to-do', 300);
    if ('note' in p) row.note = str(p.note, 5000);
    if ('due_date' in p) row.due_date = date(p.due_date);
    if ('course_id' in p) row.course_id = await myCourse(q, user, p.course_id);
    if ('status' in p) {
      row.status = oneOf(p.status, ['todo', 'doing', 'hold', 'done'], 'todo');
      if (row.status !== old?.status) row.done_at = row.status === 'done' ? new Date() : null;
    }
    if (old) await update(q, 'todos', old.id, row);
    else {
      const [{ n }] = await q('SELECT count(*)::int AS n FROM todos WHERE user_id=$1', [user.id]);
      if (n >= 2000) throw new Oops('Your to-do list is full. Delete some finished ones first.');
      await insert(q, 'todos', { ...row, user_id: user.id });
    }
  },
  async 'todo.delete'({ q, user }, p) { await q('DELETE FROM todos WHERE id=$1 AND user_id=$2', [int(p.id), user.id]); },
  async 'page.save'({ q, user }, p) {
    const row = { title: str(p.title, 200), body: str(p.body, 60000), course_id: await myCourse(q, user, p.course_id), updated_at: new Date() };
    if (p.id) return { id: (await update(q, 'pages', (await own(q, 'pages', user, p.id)).id, row)).id };
    const [{ n }] = await q('SELECT count(*)::int AS n FROM pages WHERE user_id=$1', [user.id]);
    if (n >= 500) throw new Oops('You have 500 pages, which is the limit. Delete one first.');
    return { id: (await insert(q, 'pages', { ...row, user_id: user.id })).id };
  },
  async 'page.delete'({ q, user }, p) { await q('DELETE FROM pages WHERE id=$1 AND user_id=$2', [int(p.id), user.id]); },

  // ---- study plan ----
  async 'study.save'({ q, user }, p) {
    await update(q, 'users', user.id, { study: cleanStudy(p.study || DEFAULT_STUDY), plan_sig: null });
    if (!planActive(p.study)) await q('DELETE FROM study_sessions WHERE user_id=$1 AND auto AND NOT done AND NOT edited AND date>=$2', [user.id, nowIn((await getSettings(q)).timezone).date]);
  },
  // "Plan for this": a countdown rule for one exam or deadline.
  async 'study.plan_event'({ q, user }, p) {
    const i = await visibleItem(q, user, p.item_id);
    const study = cleanStudy({ ...(user.study || DEFAULT_STUDY), auto: true });
    study.rules = study.rules.filter((r) => r.item_id !== i.id);
    if (!p.remove) {
      const rule = { id: `e${i.id}`, type: 'before', on: true, minutes: p.minutes, lead: p.lead, ramp: p.ramp, notify: p.notify, item_id: i.id, label: str(p.label, 120), tags: 'exam' };
      study.rules = cleanStudy({ ...study, rules: [...study.rules, rule] }).rules;
    }
    await update(q, 'users', user.id, { study, plan_sig: null });
  },
  /** Plan builder: adds or changes one plan without touching the other rules. */
  async 'plan.save'({ q, user }, p) {
    const study = cleanStudy(user.study || DEFAULT_STUDY);
    study.rules = study.rules.filter((r) => r.id !== p.plan?.id);
    if (!p.remove) {
      if (study.rules.filter((r) => r.type === 'plan').length >= 8) throw new Oops('You have 8 plans already. Remove one first.');
      study.rules.push(...cleanStudy({ rules: [{ ...p.plan, type: 'plan', on: p.plan?.on !== false }] }).rules);
    }
    await update(q, 'users', user.id, { study, plan_sig: null });
    if (!planActive(study)) await q('DELETE FROM study_sessions WHERE user_id=$1 AND auto AND NOT done AND NOT edited AND date>=$2', [user.id, nowIn((await getSettings(q)).timezone).date]);
    return { id: study.rules.at(-1)?.id };
  },
  async 'session.save'({ q, user }, p) {
    const row = {};
    const old = p.id ? await own(q, 'study_sessions', user, p.id) : null;
    if ('notify' in p) row.notify = !!p.notify;
    if (old && p.keep) row.edited = true;
    if (old && ('done' in p || 'read_done' in p || 'math_done' in p)) {
      const next = 'done' in p ? { read_done: !!p.done, math_done: !!p.done } : { read_done: 'read_done' in p ? !!p.read_done : old.read_done || old.done, math_done: 'math_done' in p ? !!p.math_done : old.math_done || old.done };
      Object.assign(row, next, { done: partsOf({ ...old, ...next, done: false }).every((x) => x.done) });
    }
    if (!old || 'title' in p) {
      row.title = need(p.title, 'What you will study', 200);
      row.date = date(p.date);
      row.start_time = time(p.start_time);
      row.end_time = time(p.end_time);
      row.course_id = await myCourse(q, user, p.course_id);
      if (!row.date) throw new Oops('Pick a date.');
      if (!row.start_time || !row.end_time || row.start_time >= row.end_time) throw new Oops('Pick a start time that is before the end time.');
      const [c] = row.course_id ? await q('SELECT CASE WHEN p.type_set THEN p.study_type ELSE c.study_type END AS type, COALESCE(p.read_share,50) AS share FROM courses c LEFT JOIN course_prefs p ON p.course_id=c.id AND p.user_id=$2 WHERE c.id=$1', [row.course_id, user.id]) : [];
      const len = lengthOf(row);
      const kind = old?.kind || 'own';
      if (kind === 'assignment') Object.assign(row, { read_min: len, math_min: 0 });
      else if ('math_min' in p && int(p.math_min) !== null) { row.math_min = clamp(p.math_min, 0, len, 0); row.read_min = len - row.math_min; } else Object.assign(row, splitTime(len, c?.type, c?.share));
      if (old) { row.edited = true; row.missed = null; row.pushed = false; }
    }
    if (old) await update(q, 'study_sessions', old.id, row);
    else await insert(q, 'study_sessions', { ...row, user_id: user.id, kind: 'own' });
  },
  async 'session.delete'({ q, user }, p) {
    const s = await own(q, 'study_sessions', user, p.id);
    // An automatic session is marked as skipped, so the planner does not bring it back.
    if (s.auto) await update(q, 'study_sessions', s.id, { skipped: true });
    else await q('DELETE FROM study_sessions WHERE id=$1', [s.id]);
  },

  /** After the focus timer: what was finished, how long it took, and what the student wrote. */
  async 'session.finish'({ db, q, user }, p) {
    const s = await own(q, 'study_sessions', user, p.id);
    const next = { read_done: !!p.read_done, math_done: !!p.math_done };
    const spent = clamp(p.spent, 0, 1440, 0);
    await db.tx(async (tq) => {
      await update(tq, 'study_sessions', s.id, { ...next, done: partsOf({ ...s, ...next, done: false }).every((x) => x.done), spent: s.spent + spent });
      const body = str(p.body, 20000);
      const [j] = await tq('SELECT * FROM study_journal WHERE user_id=$1 AND session_id=$2', [user.id, s.id]);
      if (j) await update(tq, 'study_journal', j.id, { body, spent: j.spent + spent, updated_at: new Date() });
      else if (body || spent) await insert(tq, 'study_journal', { user_id: user.id, session_id: s.id, course_id: s.course_id, date: s.date, title: s.title, body, spent });
      const mine = (s.topics || []).filter((t) => !t.topic_id).map((t) => t.id).filter(Boolean);
      const topics = await tq('SELECT id,chapter_id FROM topics WHERE id=ANY($1::int[])', [ints(p.topics).filter((x) => (s.topics || []).some((t) => t.topic_id === x))]);
      for (const t of topics) await tq('INSERT INTO topic_progress (user_id,topic_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [user.id, t.id]);
      for (const h of new Set(topics.map((t) => t.chapter_id))) await syncChapter(tq, h, user.id);
      for (const id of ints(p.chapters).filter((x) => mine.includes(x))) await tq('INSERT INTO chapter_progress (user_id,chapter_id,percent) VALUES ($1,$2,100) ON CONFLICT (user_id,chapter_id) DO UPDATE SET percent=100', [user.id, id]);
    });
  },
  async 'journal.save'({ q, user }, p) {
    const body = str(p.body, 20000);
    if (p.id) { await update(q, 'study_journal', (await own(q, 'study_journal', user, p.id)).id, { body, updated_at: new Date() }); return; }
    if (p.session_id) {
      const s = await own(q, 'study_sessions', user, p.session_id);
      const [j] = await q('SELECT id FROM study_journal WHERE user_id=$1 AND session_id=$2', [user.id, s.id]);
      if (j) await update(q, 'study_journal', j.id, { body, updated_at: new Date() });
      else await insert(q, 'study_journal', { user_id: user.id, session_id: s.id, course_id: s.course_id, date: s.date, title: s.title, body });
      return;
    }
    const d = date(p.date);
    if (!d) throw new Oops('Pick a date.');
    await insert(q, 'study_journal', { user_id: user.id, course_id: await myCourse(q, user, p.course_id), date: d, title: str(p.title, 200), body });
  },
  async 'journal.delete'({ q, user }, p) { await q('DELETE FROM study_journal WHERE id=$1 AND user_id=$2', [int(p.id), user.id]); },
  // Missed sessions: add their time to the next days, or let them go.
  async 'missed.carry'({ db, q, user }, p) {
    const { date: today, time: now } = nowIn((await getSettings(q)).timezone);
    const days = clamp(p.days, 1, 14, 3);
    const r = await db.tx((tq) => carryMissed(tq, user, today, now, days, ints(p.ids, 100)));
    if (p.always) await update(q, 'users', user.id, { study: { ...cleanStudy(user.study || DEFAULT_STUDY), missed: 'auto', missed_days: days } });
    return r;
  },
  async 'missed.drop'({ q, user }, p) { await q("UPDATE study_sessions SET missed='dropped' WHERE user_id=$1 AND id=ANY($2::int[]) AND NOT done", [user.id, ints(p.ids, 100)]); },
  async 'course.type'({ q, user }, p) {
    const id = await myCourse(q, user, p.course_id);
    if (!id) throw new Oops('That course is not one of yours.', 404);
    await q('INSERT INTO course_prefs (user_id,course_id,study_type,read_share) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id,course_id) DO UPDATE SET study_type=EXCLUDED.study_type, read_share=EXCLUDED.read_share, type_set=true', [user.id, id, oneOf(p.type, ['theory', 'math', 'both'], 'theory'), clamp(p.share, 10, 90, 50)]);
  },

  // ---- personal tags ----
  async 'mytag.save'({ q, user }, p) {
    const row = { name: need(p.name, 'A tag name', 30), color: color(p.color), kind: oneOf(p.kind, ['other', 'exam', 'deadline'], 'other'), remind_days: ints(p.remind_days, 8).filter((d) => d >= 0 && d <= 30) };
    if (p.id) {
      const [t] = await q('SELECT id FROM tags WHERE id=$1 AND owner_id=$2', [int(p.id), user.id]);
      if (!t) throw new Oops('That tag was already removed.', 404);
      return { id: (await update(q, 'tags', t.id, row)).id };
    }
    const [{ n }] = await q('SELECT count(*)::int AS n FROM tags WHERE owner_id=$1', [user.id]);
    if (n >= 60) throw new Oops('You have 60 tags already. Delete one first.');
    return { id: (await insert(q, 'tags', { ...row, owner_id: user.id })).id };
  },
  async 'mytag.delete'({ q, user }, p) { await q('DELETE FROM tags WHERE id=$1 AND owner_id=$2', [int(p.id), user.id]); },

  // ---- earlier semesters ----
  async 'history.load'({ q, user }, p) {
    const [s] = await q('SELECT semester_id FROM user_semesters WHERE user_id=$1 AND semester_id=$2', [user.id, int(p.semester_id)]);
    if (!s) throw new Oops('You were not in that semester.', 403);
    const a = await academic(q, user, s.semester_id);
    a.items = a.items.filter((i) => !i.owner_id);
    return { data: a };
  },
};
export { MY_COURSES };
