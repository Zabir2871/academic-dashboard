// Routine items, class changes, and everything a CR controls.
import { insert, update, getSettings } from '../db.js';
import { addDays, niceDate, nowIn, span, weekdayOf, DAYS } from '../../shared/schedule.js';
import { canManage, crsOf, syncChapter } from '../data.js';
import { audience, label, push, tell } from '../notify.js';
import { Oops, clamp, date, int, ints, limit, need, oneOf, str, time, url } from '../util.js';

const today = async (q) => nowIn((await getSettings(q)).timezone).date;
export function guard(user, semesterId) {
  if (!canManage(user, semesterId)) throw new Oops('Only the CR of this semester or the SuperUser can change this.', 403);
}
async function courseFor(ctx, id) {
  const [c] = await ctx.q('SELECT * FROM courses WHERE id=$1', [int(id)]);
  if (!c) throw new Oops('That course was removed.', 404);
  guard(ctx.user, c.semester_id);
  return c;
}
/** Who may change an entry: its owner, the leader of its group, or the CR / SuperUser for official ones. */
export async function mayEdit(ctx, i) {
  if (i.owner_id) { if (i.owner_id !== ctx.user.id) throw new Oops('That is not in the routine any more.', 404); return; }
  if (i.group_id) {
    const [g] = await ctx.q('SELECT leader_id FROM groups WHERE id=$1', [i.group_id]);
    if (g?.leader_id !== ctx.user.id) throw new Oops('Only the group leader can change this.', 403);
    return;
  }
  guard(ctx.user, i.semester_id);
}
async function announce(ctx, item, n) {
  if (!item.semester_id && !item.group_id) return;
  const ids = (item.group_id ? await ctx.q("SELECT user_id AS id FROM group_members WHERE group_id=$1 AND status='member'", [item.group_id]) : await audience(ctx.q, item.semester_id, item.course_id)).map((r) => r.id);
  const msgs = await tell(ctx.q, ids, { ...n, item_id: n.item_id === undefined ? item.id : n.item_id }, ctx.user.id);
  ctx.later(() => push(ctx.q, msgs));
}
export function cleanCustom(input, fields, tagId) {
  const out = {};
  for (const f of fields) {
    if (f.tag_ids?.length && !f.tag_ids.includes(tagId)) continue;
    const v = input?.[f.id];
    const s = f.type === 'checkbox' ? !!v : str(v, 2000);
    if (f.required && !s) throw new Oops(`${f.label} is needed.`);
    if (f.type === 'link' && s) out[f.id] = url(s);
    else if (s) out[f.id] = s;
  }
  return out;
}

export const routine = {
  /** Finals week, set by the CR or the SuperUser. The combined viva goes inside it. */
  async 'finals.save'(ctx, p) {
    const id = int(p.semester_id);
    guard(ctx.user, id);
    const from = date(p.finals_from);
    const until = date(p.finals_until);
    if (from && until && from > until) throw new Oops('Finals week ends before it starts.');
    await update(ctx.q, 'semesters', id, { finals_from: from, finals_until: until });
  },
  /** One dialog saves everything: official or personal, weekly or once. */
  async 'item.save'(ctx, p) {
    const { q, user } = ctx;
    const old = p.id ? (await q('SELECT * FROM routine_items WHERE id=$1', [int(p.id)]))[0] : null;
    if (p.id && !old) throw new Oops('That was already removed from the routine.', 404);
    const group_id = old ? old.group_id : int(p.group_id);
    const personal = old ? !!old.owner_id : !!p.personal && !group_id;
    const semester_id = personal || group_id ? null : old ? old.semester_id : int(p.semester_id);
    if (!(personal && !old)) await mayEdit(ctx, old || { group_id, semester_id });
    const [group] = group_id ? await q('SELECT * FROM groups WHERE id=$1', [group_id]) : [null];

    const settings = await getSettings(q);
    const form = personal || group ? 'personal' : 'routine';
    const rules = settings.form_rules?.[form] || {};
    const row = {
      title: str(p.title, 160), room: str(p.room, 80), details: str(p.details, 5000), marks: str(p.marks, 20), link: url(p.link),
      start_time: time(p.start_time), end_time: time(p.end_time), repeat: p.repeat === 'weekly' ? 'weekly' : 'once', updated_at: new Date(),
    };
    for (const k of ['title', 'room', 'details', 'marks', 'link', 'start_time', 'end_time']) if (rules[k]?.required && !rules[k]?.hidden && !row[k]) throw new Oops('Fill in every field marked as needed.');
    const [tag] = await q('SELECT * FROM tags WHERE id=$1 AND (owner_id IS NULL OR owner_id=$2)', [int(p.tag_id), personal ? user.id : -1]);
    if (!tag) throw new Oops('Pick a tag.');
    row.tag_id = tag.id;
    row.syllabus = str(p.syllabus, 3000);
    row.all_courses = !personal && !group && !!p.all_courses;
    row.group_work = !personal && !group && tag.groupable && !!p.group_work;
    row.group_size = row.group_work && int(p.group_size) ? clamp(p.group_size, 2, 60, 5) : null;
    row.course_id = group ? group.course_id : row.all_courses ? null : int(p.course_id);
    if (row.course_id !== null) {
      const [c] = await q('SELECT id,semester_id FROM courses WHERE id=$1', [row.course_id]);
      if (!c || (!personal && !group && c.semester_id !== semester_id)) throw new Oops('That course is not in this semester.');
    }
    if (!row.course_id && !row.title && !row.all_courses) throw new Oops(personal ? 'Give it a title.' : 'Pick a course, or give it a title.');
    if (row.end_time && !row.start_time) throw new Oops('Add a start time too.');
    if (row.start_time && row.end_time && row.start_time >= row.end_time) throw new Oops('The start time has to be before the end time.');
    row.chapter_ids = row.course_id ? (await q('SELECT id FROM chapters WHERE course_id=$1 AND id=ANY($2::int[])', [row.course_id, ints(p.chapter_ids, 300)])).map((c) => c.id)
      : row.all_courses ? (await q('SELECT h.id FROM chapters h JOIN courses c ON c.id=h.course_id WHERE c.semester_id=$1 AND h.id=ANY($2::int[]) ORDER BY h.course_id,h.sort,h.id', [semester_id, ints(p.chapter_ids, 300)])).map((c) => c.id) : [];
    // Chosen topics narrow a chapter down. A chapter without chosen topics counts as a whole.
    row.topic_ids = row.chapter_ids.length ? (await q('SELECT id FROM topics WHERE chapter_id=ANY($1::int[]) AND id=ANY($2::int[])', [row.chapter_ids, ints(p.topic_ids, 1000)])).map((t) => t.id) : [];
    const [part] = !personal && !group && row.course_id && int(p.part_id) ? await q('SELECT id FROM course_parts WHERE id=$1 AND course_id=$2', [int(p.part_id), row.course_id]) : [null];
    row.part_id = part?.id ?? null;
    row.best_count = p.best_count !== false;
    row.custom = cleanCustom(p.custom, await q('SELECT * FROM form_fields WHERE form=$1', [form]), tag.id);

    const now = await today(q);
    let weekdays = [];
    if (row.repeat === 'weekly') {
      weekdays = ints(p.weekdays).filter((d) => d >= 0 && d <= 6);
      if (!weekdays.length) throw new Oops('Pick at least one day of the week.');
      if (old && weekdays.length > 1) throw new Oops('One weekly class stays on one day. Add the other day as a new class.');
      if (!row.start_time || !row.end_time) throw new Oops('A weekly class needs a start and an end time.');
      row.date = null;
      row.from_date = date(p.from_date);
      row.until_date = date(p.until_date);
      if (row.from_date && row.until_date && row.from_date > row.until_date) throw new Oops('The first date has to be before the last date.');
    } else {
      row.date = date(p.date);
      if (!row.date) throw new Oops('Pick a date.');
      Object.assign(row, { weekday: null, from_date: null, until_date: null });
    }

    const [course] = row.course_id ? await q('SELECT * FROM courses WHERE id=$1', [row.course_id]) : [null];
    const name = (group ? `Group ${group.number}: ` : '') + (row.all_courses ? row.title || `${tag.name} for all courses` : label({ title: row.title }, tag, course));
    const saved = [];
    await ctx.db.tx(async (tq) => {
      if (old) {
        const applyFrom = date(p.apply_from);
        // "From this date on": close the old weekly class the day before, so past classes and their notes keep their old time.
        if (old.repeat === 'weekly' && row.repeat === 'weekly' && applyFrom) {
          await update(tq, 'routine_items', old.id, { until_date: addDays(applyFrom, -1) });
          const fresh = await insert(tq, 'routine_items', { ...row, weekday: weekdays[0], from_date: applyFrom, owner_id: old.owner_id, group_id, semester_id, created_on: old.created_on, created_by: old.created_by });
          if (old.weekday === weekdays[0]) for (const t of ['item_exceptions', 'class_logs', 'class_notes', 'results']) await tq(`UPDATE ${t} SET item_id=$1 WHERE item_id=$2 AND date>=$3`, [fresh.id, old.id, applyFrom]);
          saved.push(fresh);
        } else saved.push(await update(tq, 'routine_items', old.id, { ...row, weekday: row.repeat === 'weekly' ? weekdays[0] : null, cancelled: false }));
      } else {
        const [{ n }] = await tq('SELECT count(*)::int AS n FROM routine_items WHERE created_by=$1 AND owner_id IS NOT DISTINCT FROM $2', [user.id, personal ? user.id : null]);
        if (personal && n >= 1500) throw new Oops('Your personal routine is full. Delete old entries first.');
        for (const weekday of row.repeat === 'weekly' ? weekdays : [null]) saved.push(await insert(tq, 'routine_items', { ...row, weekday, owner_id: personal ? user.id : null, group_id, semester_id, created_on: now, created_by: user.id }));
      }
    });
    if (!personal && !p.quiet) {
      const s = saved[0];
      if (row.repeat === 'once') {
        if (row.date >= now) await announce(ctx, s, { type: old ? 'change' : 'new', title: old ? `${name} was updated` : `New: ${name}`, body: `${niceDate(row.date)}, ${span(row.start_time, row.end_time)}${row.room ? `, ${row.room}` : ''}`, item_date: row.date, plan: !old && !group && (tag.kind === 'exam' || tag.kind === 'deadline') });
      } else await announce(ctx, s, { type: 'change', title: `${name}: weekly routine ${old ? 'changed' : 'added'}`, body: `Every ${weekdays.map((d) => DAYS[d]).join(', ')}, ${span(row.start_time, row.end_time)}${row.room ? `, ${row.room}` : ''}`, item_id: null });
    }
    return { id: saved[0].id };
  },

  async 'item.delete'(ctx, p) {
    const [i] = await ctx.q('SELECT i.*, t.name AS tag_name, c.short, c.code FROM routine_items i LEFT JOIN tags t ON t.id=i.tag_id LEFT JOIN courses c ON c.id=i.course_id WHERE i.id=$1', [int(p.id)]);
    if (!i) return;
    await mayEdit(ctx, i);
    const from = date(p.from_date);
    // Ending a weekly class keeps its past classes and everyone's notes; only a full delete removes them.
    if (i.repeat === 'weekly' && from) await update(ctx.q, 'routine_items', i.id, { until_date: addDays(from, -1) });
    else await ctx.q('DELETE FROM routine_items WHERE id=$1', [i.id]);
    if (!i.owner_id && !p.quiet && (i.repeat === 'weekly' || i.date >= (await today(ctx.q)))) {
      await announce(ctx, i, { type: 'change', title: `${label(i, { name: i.tag_name }, i)} was removed`, body: i.repeat === 'weekly' ? `No longer every ${DAYS[i.weekday]}` : niceDate(i.date), item_id: null });
    }
  },

  /** Cancel or move one date of a weekly class, or a one-off event. action: cancel | change | restore */
  async 'item.change'(ctx, p) {
    const { q, user } = ctx;
    const [i] = await q('SELECT i.*, t.name AS tag_name, c.short, c.code FROM routine_items i LEFT JOIN tags t ON t.id=i.tag_id LEFT JOIN courses c ON c.id=i.course_id WHERE i.id=$1', [int(p.item_id)]);
    if (!i) throw new Oops('That was already removed from the routine.', 404);
    await mayEdit(ctx, i);
    const d = date(p.date);
    if (!d || (i.repeat === 'weekly' && weekdayOf(d) !== i.weekday) || (i.repeat !== 'weekly' && d !== i.date)) throw new Oops('That class is not on this date.');
    const note = str(p.note, 300);
    const name = label(i, { name: i.tag_name }, i);
    const c = { new_date: date(p.new_date), new_start: time(p.new_start), new_end: time(p.new_end), new_room: str(p.new_room, 80) || null };
    if (p.action === 'change') {
      const s = c.new_start || i.start_time;
      const e = c.new_end || i.end_time;
      if (s && e && s >= e) throw new Oops('The start time has to be before the end time.');
    }
    let msg;
    let shown = d;
    if (p.action === 'restore') {
      await q('DELETE FROM item_exceptions WHERE item_id=$1 AND date=$2', [i.id, d]);
      if (i.repeat !== 'weekly') await update(q, 'routine_items', i.id, { cancelled: false });
      msg = { title: `${name} is back to its usual time`, body: `${niceDate(d)}, ${span(i.start_time, i.end_time)}` };
    } else if (p.action === 'cancel') {
      if (i.repeat === 'weekly') await q("INSERT INTO item_exceptions (item_id,date,action,note) VALUES ($1,$2,'cancel',$3) ON CONFLICT (item_id,date) DO UPDATE SET action='cancel',new_date=NULL,new_start=NULL,new_end=NULL,new_room=NULL,note=EXCLUDED.note", [i.id, d, note]);
      else await update(q, 'routine_items', i.id, { cancelled: true });
      msg = { title: `${name} is cancelled`, body: `${niceDate(d)}${note ? `. ${note}` : ''}` };
    } else {
      if (i.repeat === 'weekly') await q("INSERT INTO item_exceptions (item_id,date,action,new_date,new_start,new_end,new_room,note) VALUES ($1,$2,'change',$3,$4,$5,$6,$7) ON CONFLICT (item_id,date) DO UPDATE SET action='change',new_date=EXCLUDED.new_date,new_start=EXCLUDED.new_start,new_end=EXCLUDED.new_end,new_room=EXCLUDED.new_room,note=EXCLUDED.note", [i.id, d, c.new_date, c.new_start, c.new_end, c.new_room, note]);
      else {
        await ctx.db.tx(async (tq) => {
          shown = c.new_date || i.date;
          await update(tq, 'routine_items', i.id, { date: shown, start_time: c.new_start || i.start_time, end_time: c.new_end || i.end_time, room: c.new_room || i.room, cancelled: false });
          if (shown !== i.date) for (const t of ['class_logs', 'class_notes', 'results']) await tq(`UPDATE ${t} SET date=$1 WHERE item_id=$2 AND date=$3`, [shown, i.id, i.date]);
        });
      }
      msg = { title: `${name} has moved`, body: `Now ${niceDate(c.new_date || d)}, ${span(c.new_start || i.start_time, c.new_end || i.end_time)}${c.new_room || i.room ? `, ${c.new_room || i.room}` : ''}${note ? `. ${note}` : ''}` };
    }
    if (!i.owner_id && !p.quiet) await announce(ctx, i, { type: 'change', ...msg, item_date: shown });
    return { date: shown };
  },

  // ---- CR and SuperUser ----
  async 'manage.load'(ctx, p) {
    const { q, user } = ctx;
    const id = int(p.semester_id);
    guard(user, id);
    const [courses, items, holidays, people, crs] = await Promise.all([
      q('SELECT * FROM courses WHERE semester_id=$1 ORDER BY kind<>\'core\',sort,id', [id]),
      q('SELECT * FROM routine_items WHERE owner_id IS NULL AND semester_id=$1 ORDER BY id', [id]),
      q('SELECT * FROM holidays WHERE semester_id IS NULL OR semester_id=$1 ORDER BY from_date', [id]),
      q('SELECT count(*)::int AS n FROM users WHERE semester_id=$1 AND NOT disabled', [id]),
      crsOf(q, id),
    ]);
    const cids = courses.map((c) => c.id);
    const iids = items.map((i) => i.id);
    const [chapters, books, exceptions, logs, topics, parts] = await Promise.all([
      q('SELECT * FROM chapters WHERE course_id=ANY($1::int[]) ORDER BY course_id,sort,id', [cids]),
      q('SELECT * FROM books WHERE course_id=ANY($1::int[]) ORDER BY course_id,main DESC,sort,id', [cids]),
      q('SELECT * FROM item_exceptions WHERE item_id=ANY($1::int[])', [iids]),
      q('SELECT item_id,date,topic,chapter_id FROM class_logs WHERE item_id=ANY($1::int[])', [iids]),
      q('SELECT t.* FROM topics t JOIN chapters h ON h.id=t.chapter_id WHERE h.course_id=ANY($1::int[]) ORDER BY t.chapter_id,t.sort,t.id', [cids]),
      q('SELECT * FROM course_parts WHERE course_id=ANY($1::int[]) ORDER BY course_id,sort,id', [cids]),
    ]);
    return { manage: { semester_id: id, courses, items, holidays, chapters, books, exceptions, logs, topics, parts, crs, students: people[0].n } };
  },
  async 'log.save'(ctx, p) {
    const [i] = await ctx.q('SELECT * FROM routine_items WHERE id=$1 AND owner_id IS NULL', [int(p.item_id)]);
    if (!i) throw new Oops('That class was removed.', 404);
    guard(ctx.user, i.semester_id);
    const d = date(p.date);
    if (!d) throw new Oops('That class has no date.');
    const topic = str(p.topic, 1000);
    const [ch] = await ctx.q('SELECT id FROM chapters WHERE id=$1 AND course_id=$2', [int(p.chapter_id), i.course_id]);
    if (!topic && !ch) await ctx.q('DELETE FROM class_logs WHERE item_id=$1 AND date=$2', [i.id, d]);
    else await ctx.q('INSERT INTO class_logs (item_id,date,topic,chapter_id,by_user) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (item_id,date) DO UPDATE SET topic=EXCLUDED.topic, chapter_id=EXCLUDED.chapter_id, by_user=EXCLUDED.by_user', [i.id, d, topic, ch?.id ?? null, ctx.user.id]);
  },
  async 'course.details'(ctx, p) {
    const c = await courseFor(ctx, p.id);
    const row = {};
    for (const [k, max] of [['instructor', 120], ['instructor_contact', 200], ['room', 80], ['description', 5000], ['marking', 2000]]) if (k in p) row[k] = str(p[k], max);
    if ('study_type' in p) row.study_type = oneOf(p.study_type, ['theory', 'math', 'both'], 'theory');
    if ('link' in p) row.link = url(p.link);
    if ('custom' in p) row.custom = cleanCustom(p.custom, await ctx.q("SELECT * FROM form_fields WHERE form='course'"), null);
    if (Object.keys(row).length) await update(ctx.q, 'courses', c.id, row);
  },
  async 'book.save'(ctx, p) {
    const c = await courseFor(ctx, p.course_id);
    const row = { title: need(p.title, 'A book title', 200), author: str(p.author, 200), edition: str(p.edition, 60), link: url(p.link), note: str(p.note, 500), main: !!p.main };
    if (p.id) await ctx.q('UPDATE books SET title=$1,author=$2,edition=$3,link=$4,note=$5,main=$6 WHERE id=$7 AND course_id=$8', [...Object.values(row), int(p.id), c.id]);
    else await insert(ctx.q, 'books', { ...row, course_id: c.id });
  },
  async 'book.delete'(ctx, p) {
    const c = await courseFor(ctx, p.course_id);
    await ctx.q('DELETE FROM books WHERE id=$1 AND course_id=$2', [int(p.id), c.id]);
  },
  async 'chapter.save'(ctx, p) {
    const c = await courseFor(ctx, p.course_id);
    const [book] = int(p.book_id) ? await ctx.q('SELECT id FROM books WHERE id=$1 AND course_id=$2', [int(p.book_id), c.id]) : [null];
    const extra = { book_id: book?.id ?? null, pages: str(p.pages, 60) };
    if (p.id) {
      await ctx.q('UPDATE chapters SET title=$1,number=$2,book_id=$3,pages=$4 WHERE id=$5 AND course_id=$6', [need(p.title, 'A chapter title', 200), str(p.number, 12), extra.book_id, extra.pages, int(p.id), c.id]);
      return;
    }
    // Many at once: one chapter per line, and lines that begin with a dash are topics of the chapter above.
    const lines = String(p.title ?? '').slice(0, 20000).split('\n').filter((s) => s.trim());
    const list = [];
    for (const line of lines) {
      const t = line.trim();
      if (list.length && /^[-*•]\s*\S/.test(t)) { list.at(-1).topics.push(t.replace(/^[-*•]\s*/, '')); continue; }
      const m = t.replace(/^[-*•]\s*/, '').match(/^(?:(?:chapter|ch)\.?\s*)?(\d{1,2}(?:\.\d{1,2})?)\s*[.):–-]\s+(.+)$/i);
      list.push({ title: m ? m[2] : t.replace(/^[-*•]\s*/, ''), number: m ? m[1] : '', topics: [] });
    }
    if (!list.length) throw new Oops('A chapter title is needed.');
    if (list.length > 80) throw new Oops('That is more than 80 chapters. Add them in two parts.');
    if (list.length === 1) { if (str(p.number, 12)) list[0].number = str(p.number, 12); list[0].topics.push(...str(p.topics, 8000).split('\n').map((x) => x.trim().replace(/^[-*•]\s*/, '')).filter(Boolean)); }
    const [{ n }] = await ctx.q('SELECT COALESCE(max(sort),0)::int AS n FROM chapters WHERE course_id=$1', [c.id]);
    await ctx.db.tx(async (q) => {
      for (const [i, x] of list.entries()) {
        const row = await insert(q, 'chapters', { course_id: c.id, title: x.title.slice(0, 200), number: x.number, ...extra, sort: n + i + 1 });
        for (const [j, t] of x.topics.slice(0, 80).entries()) await insert(q, 'topics', { chapter_id: row.id, title: t.slice(0, 200), sort: j + 1 });
      }
    });
    return { added: list.length };
  },
  // ---- topics inside a chapter ----
  async 'topic.save'(ctx, p) {
    const c = await courseFor(ctx, p.course_id);
    if (p.id) { await ctx.q('UPDATE topics SET title=$1 WHERE id=$2 AND chapter_id IN (SELECT id FROM chapters WHERE course_id=$3)', [need(p.title, 'A topic', 200), int(p.id), c.id]); return; }
    const [h] = await ctx.q('SELECT id FROM chapters WHERE id=$1 AND course_id=$2', [int(p.chapter_id), c.id]);
    if (!h) throw new Oops('That chapter was removed.', 404);
    const lines = String(p.title ?? '').slice(0, 20000).split('\n').map((s) => s.trim().replace(/^[-*•]\s*/, '').slice(0, 200)).filter(Boolean).slice(0, 80);
    if (!lines.length) throw new Oops('A topic is needed.');
    await ctx.db.tx(async (q) => {
      const [{ n, m }] = await q('SELECT count(*)::int AS n, COALESCE(max(sort),0)::int AS m FROM topics WHERE chapter_id=$1', [h.id]);
      if (n + lines.length > 120) throw new Oops('One chapter can hold 120 topics.');
      for (const [i, title] of lines.entries()) await insert(q, 'topics', { chapter_id: h.id, title, sort: m + i + 1 });
      // Whoever had already finished the chapter keeps it finished when its first topics are written down.
      if (!n) await q('INSERT INTO topic_progress (user_id,topic_id) SELECT p.user_id,t.id FROM chapter_progress p JOIN topics t ON t.chapter_id=p.chapter_id WHERE p.chapter_id=$1 AND p.percent>=100 ON CONFLICT DO NOTHING', [h.id]);
      else await syncChapter(q, h.id);
    });
  },
  async 'topic.move'(ctx, p) {
    const c = await courseFor(ctx, p.course_id);
    await ctx.q('UPDATE topics SET sort=x.o FROM unnest($1::int[]) WITH ORDINALITY AS x(id,o) WHERE topics.id=x.id AND topics.chapter_id IN (SELECT id FROM chapters WHERE course_id=$2)', [ints(p.ids, 200), c.id]);
  },
  async 'topic.delete'(ctx, p) {
    const c = await courseFor(ctx, p.course_id);
    const [t] = await ctx.q('DELETE FROM topics WHERE id=$1 AND chapter_id IN (SELECT id FROM chapters WHERE course_id=$2) RETURNING chapter_id', [int(p.id), c.id]);
    if (t) await syncChapter(ctx.q, t.chapter_id);
  },
  async 'chapter.move'(ctx, p) {
    const c = await courseFor(ctx, p.course_id);
    const ids = ints(p.ids, 500);
    await ctx.q('UPDATE chapters SET sort=x.o FROM unnest($1::int[]) WITH ORDINALITY AS x(id,o) WHERE chapters.id=x.id AND chapters.course_id=$2', [ids, c.id]);
  },
  async 'chapter.delete'(ctx, p) {
    const c = await courseFor(ctx, p.course_id);
    await ctx.q('DELETE FROM chapters WHERE id=$1 AND course_id=$2', [int(p.id), c.id]);
  },
  async 'holiday.save'(ctx, p) {
    const sem = int(p.semester_id);
    guard(ctx.user, sem);
    const row = { semester_id: sem, from_date: date(p.from_date), until_date: date(p.until_date), title: need(p.title, 'A reason', 120) };
    if (!row.from_date) throw new Oops('Pick the first day off.');
    if (row.until_date && row.until_date < row.from_date) throw new Oops('The last day off is before the first one.');
    await insert(ctx.q, 'holidays', row);
    if (sem !== null) await announce(ctx, { semester_id: sem, course_id: null }, { type: 'change', title: `No classes: ${row.title}`, body: row.until_date && row.until_date !== row.from_date ? `${niceDate(row.from_date)} to ${niceDate(row.until_date)}` : niceDate(row.from_date), item_id: null });
  },
  async 'holiday.delete'(ctx, p) {
    const [h] = await ctx.q('SELECT * FROM holidays WHERE id=$1', [int(p.id)]);
    if (!h) return;
    guard(ctx.user, h.semester_id);
    await ctx.q('DELETE FROM holidays WHERE id=$1', [h.id]);
  },
  async 'notice.send'(ctx, p) {
    const sem = int(p.semester_id);
    guard(ctx.user, sem);
    await limit(ctx.q, `notice:${ctx.user.id}`, 20, 60);
    const course = p.course_id ? await courseFor(ctx, p.course_id) : null;
    const title = need(p.title, 'A notice', 120);
    const ids = sem === null ? (await ctx.q('SELECT id FROM users WHERE NOT disabled')).map((r) => r.id) : (await audience(ctx.q, sem, course?.id ?? null)).map((r) => r.id);
    const msgs = await tell(ctx.q, ids, { type: 'notice', title: course ? `${course.short || course.code || course.title}: ${title}` : title, body: str(p.body, 1000) });
    ctx.later(() => push(ctx.q, msgs));
    return { sent: ids.length };
  },
};
