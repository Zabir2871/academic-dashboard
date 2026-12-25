// SuperUser: people, semesters, courses, tags, forms, texts, settings, and the database itself.
import { getSettings, insert, setSetting, update } from '../db.js';
import { DEFAULT_SETTINGS, PRIVATE_TABLES, SCHEMA_VERSION, TABLES, upgrade } from '../schema.js';
import { num } from '../../shared/marks.js';
import { DEFAULT_STUDY } from '../../shared/planner.js';
import { Oops, checkPassword, clamp, classKey, color, date, hashPassword, int, ints, limit, need, newPassword, oneOf, str, token, url } from '../util.js';
import { newUser } from './account.js';
import { cleanCustom } from './routine.js';
import { loadSample, removeSample } from '../sample.js';

const HIDDEN = new Set(['password_hash', 'cal_token', 'keys']); // never shown or edited in the Database section
const HIDDEN_KEYS = ['vapid', 'schema_version'];

async function unlocked(ctx) {
  const [s] = await ctx.q('SELECT unlocked_until>now() AS ok FROM sessions WHERE token_hash=$1', [ctx.tokenHash]);
  if (!s?.ok) throw new Oops('Enter your password to unlock the database.', 423);
}
const table = (t) => { if (!TABLES.includes(t) || PRIVATE_TABLES.includes(t)) throw new Oops('There is no such table.'); return t; };
async function columns(q, t) {
  return q(`SELECT c.column_name AS name, c.udt_name AS type, c.is_nullable='YES' AS nullable, c.column_default AS preset,
    EXISTS (SELECT 1 FROM information_schema.key_column_usage k JOIN information_schema.table_constraints x ON x.constraint_name=k.constraint_name AND x.table_name=k.table_name WHERE x.constraint_type='PRIMARY KEY' AND k.table_name=c.table_name AND k.column_name=c.column_name AND k.table_schema='public') AS pk
    FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=$1 ORDER BY c.ordinal_position`, [t]);
}
const mask = (rows) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, HIDDEN.has(k) && v ? 'hidden' : v])));

export const superuser = {
  async 'super.load'({ q }) {
    const [users, courses, settings, counts, parts] = await Promise.all([
      q('SELECT id,name,nickname,class_id,role,cr_semesters,cr_label,cr_color,semester_id,major_track_id,minor_track_id,disabled,created_at,last_seen FROM users ORDER BY role=\'super\' DESC, role=\'cr\' DESC, name'),
      q('SELECT c.*, (SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id) AS picked, (SELECT count(*)::int FROM routine_items i WHERE i.course_id=c.id AND i.owner_id IS NULL) AS entries FROM courses c ORDER BY semester_id,kind<>\'core\',track_id NULLS FIRST,sort,id'),
      getSettings(q),
      q('SELECT (SELECT count(*)::int FROM routine_items WHERE owner_id IS NULL) AS entries, (SELECT count(*)::int FROM push_subs) AS devices, pg_database_size(current_database())::float8 AS bytes'),
      q('SELECT * FROM course_parts ORDER BY course_id,sort,id'),
    ]);
    return { super: { users, courses, parts, settings: { ...Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, settings[k]])) }, ...counts[0], last_runs: { morning: settings.last_morning || null, evening: settings.last_evening || null } } };
  },

  // ---- people ----
  async 'user.save'(ctx, p) {
    const { q, user } = ctx;
    const row = {};
    if (!p.id) {
      const [{ taken }] = await q('SELECT EXISTS (SELECT 1 FROM users WHERE class_key=$1) AS taken', [classKey(p.class_id)]);
      if (taken) throw new Oops('An account with this class ID already exists.');
      await newUser(q, { name: need(p.name, 'A name', 80), nickname: need(p.nickname, 'A nickname', 30), class_id: need(p.class_id, 'A class ID', 40), class_key: classKey(p.class_id), password_hash: await hashPassword(newPassword(p.password)), study: DEFAULT_STUDY, cal_token: token(24) });
      return;
    }
    const [u] = await q('SELECT * FROM users WHERE id=$1', [int(p.id)]);
    if (!u) throw new Oops('That account was removed.', 404);
    if ('name' in p) row.name = need(p.name, 'A name', 80);
    if ('nickname' in p) row.nickname = need(p.nickname, 'A nickname', 30);
    if ('class_id' in p) {
      row.class_id = need(p.class_id, 'A class ID', 40);
      row.class_key = classKey(p.class_id);
      const [t] = await q('SELECT 1 AS x FROM users WHERE class_key=$1 AND id<>$2', [row.class_key, u.id]);
      if (t) throw new Oops('Another account already uses this class ID.');
    }
    if ('role' in p) {
      row.role = oneOf(p.role, ['student', 'cr', 'super'], u.role);
      if (u.id === user.id && row.role !== 'super') throw new Oops('You cannot remove your own SuperUser role. Make someone else SuperUser first and ask them.');
      row.cr_semesters = row.role === 'cr' ? ints(p.cr_semesters) : [];
      if (row.role === 'cr' && !row.cr_semesters.length) throw new Oops('Pick the semester this CR is in charge of.');
      if (row.role !== u.role && row.role !== 'super') {
        await insert(q, 'notifications', { user_id: u.id, type: 'notice', title: row.role === 'cr' ? 'You are now a CR' : 'Your CR role has ended', body: row.role === 'cr' ? 'The CR dashboard is in your menu. You can change the routine, syllabus and books from there.' : '' });
      }
    }
    if ('cr_label' in p) row.cr_label = str(p.cr_label, 16);
    if ('cr_color' in p) row.cr_color = color(p.cr_color);
    if ('disabled' in p) {
      if (u.id === user.id) throw new Oops('You cannot switch off your own account.');
      row.disabled = !!p.disabled;
      if (row.disabled) await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
    }
    await update(q, 'users', u.id, row);
  },
  async 'user.password'(ctx, p) {
    const [u] = await ctx.q('SELECT id FROM users WHERE id=$1', [int(p.id)]);
    if (!u) throw new Oops('That account was removed.', 404);
    await update(ctx.q, 'users', u.id, { password_hash: await hashPassword(newPassword(p.password)) });
    await ctx.q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [u.id, ctx.tokenHash]);
  },
  async 'user.delete'(ctx, p) {
    if (int(p.id) === ctx.user.id) throw new Oops('You cannot delete your own account.');
    await ctx.q('DELETE FROM users WHERE id=$1', [int(p.id)]);
  },

  // ---- semesters, tracks, courses ----
  async 'semester.save'({ q }, p) {
    const row = {
      title: need(p.title, 'A name', 60), start_date: date(p.start_date), end_date: date(p.end_date), finals_from: date(p.finals_from), finals_until: date(p.finals_until), is_open: p.is_open !== false,
      core_count: clamp(p.core_count, 0, 20, 6), major_count: clamp(p.major_count, 0, 10, 0), minor_count: clamp(p.minor_count, 0, 10, 0),
    };
    if (row.start_date && row.end_date && row.start_date > row.end_date) throw new Oops('The semester ends before it starts.');
    if (p.id) await update(q, 'semesters', int(p.id), row);
    else {
      const [{ n }] = await q('SELECT COALESCE(max(number),0)::int+1 AS n FROM semesters');
      await insert(q, 'semesters', { ...row, number: n });
    }
  },
  async 'semester.delete'({ q }, p) {
    const [{ n }] = await q('SELECT ((SELECT count(*) FROM courses WHERE semester_id=$1)+(SELECT count(*) FROM users WHERE semester_id=$1))::int AS n', [int(p.id)]);
    if (n) throw new Oops('This semester still has courses or students. Move or delete them first.');
    await q('DELETE FROM semesters WHERE id=$1', [int(p.id)]);
  },
  async 'track.save'({ q }, p) {
    const name = need(p.name, 'A name', 80);
    if (p.id) await update(q, 'tracks', int(p.id), { name });
    else await insert(q, 'tracks', { name, sort: 99 });
  },
  async 'track.delete'({ q }, p) {
    const [{ n }] = await q('SELECT count(*)::int AS n FROM courses WHERE track_id=$1', [int(p.id)]);
    if (n) throw new Oops(`${n} ${n === 1 ? 'course uses' : 'courses use'} this subject area. Change them first.`);
    await q('DELETE FROM tracks WHERE id=$1', [int(p.id)]);
  },
  async 'course.save'({ q }, p) {
    const kind = oneOf(p.kind, ['core', 'major', 'minor', 'either'], 'core');
    const [sem] = await q('SELECT id FROM semesters WHERE id=$1', [int(p.semester_id)]);
    if (!sem) throw new Oops('Pick a semester.');
    const row = {
      semester_id: sem.id, kind, track_id: kind === 'core' ? null : int(p.track_id), title: need(p.title, 'A course title', 160), code: str(p.code, 30), short: str(p.short, 14), color: color(p.color),
      credit: str(p.credit, 20), instructor: str(p.instructor, 120), instructor_contact: str(p.instructor_contact, 200), room: str(p.room, 80), study_type: oneOf(p.study_type, ['theory', 'math', 'both'], 'theory'), description: str(p.description, 5000), marking: str(p.marking, 2000), link: url(p.link),
      custom: cleanCustom(p.custom, await q("SELECT * FROM form_fields WHERE form='course'"), null),
    };
    if (kind !== 'core' && !row.track_id) throw new Oops('Pick the subject area for a major or minor course.');
    if (p.id) {
      await update(q, 'courses', int(p.id), row);
      await q('UPDATE routine_items SET semester_id=$1 WHERE course_id=$2 AND owner_id IS NULL', [sem.id, int(p.id)]);
      await q('DELETE FROM enrollments WHERE course_id=$1 AND (semester_id<>$2 OR $3)', [int(p.id), sem.id, kind === 'core']);
    } else {
      const [{ n }] = await q('SELECT COALESCE(max(sort),0)::int+1 AS n FROM courses WHERE semester_id=$1', [sem.id]);
      return { id: (await insert(q, 'courses', { ...row, sort: n })).id };
    }
  },
  // ---- course outline: how the marks are made up ----
  async 'outline.save'({ db, q }, p) {
    const [c] = await q('SELECT id FROM courses WHERE id=$1', [int(p.course_id)]);
    if (!c) throw new Oops('That course was removed.', 404);
    const tags = new Set((await q('SELECT id FROM tags WHERE owner_id IS NULL')).map((t) => t.id));
    const parts = (Array.isArray(p.parts) ? p.parts : []).slice(0, 20).map((x) => {
      const marks = num(x.marks);
      if (marks === null || marks <= 0 || marks > 200) throw new Oops('Every part needs its marks, like 15.');
      const kind = oneOf(x.kind, ['marks', 'attendance', 'final'], 'marks');
      const keep = kind === 'marks' && int(x.keep) ? clamp(x.keep, 1, 20, 1) : null;
      const planned = kind === 'marks' && int(x.planned) ? clamp(x.planned, 1, 20, 1) : null;
      if (keep && planned && keep >= planned) throw new Oops(`${str(x.name, 60) || 'One part'}: best ${keep} of ${planned} leaves nothing out. Count fewer than are held.`);
      return { id: int(x.id), name: need(x.name, 'A name for every part', 60), marks, kind, tag_ids: kind === 'attendance' ? [] : ints(x.tag_ids).filter((t) => tags.has(t)), keep, planned };
    });
    if (parts.filter((x) => x.kind === 'attendance').length > 1) throw new Oops('Attendance can be there only once.');
    await db.tx(async (tq) => {
      await update(tq, 'courses', c.id, { total_classes: clamp(p.total_classes, 1, 200, 28) });
      await tq('DELETE FROM course_parts WHERE course_id=$1 AND NOT (id=ANY($2::int[]))', [c.id, parts.map((x) => x.id).filter(Boolean)]);
      const have = new Set((await tq('SELECT id FROM course_parts WHERE course_id=$1', [c.id])).map((x) => x.id));
      for (const [i, { id, ...row }] of parts.entries()) {
        if (have.has(id)) await update(tq, 'course_parts', id, { ...row, sort: i });
        else await insert(tq, 'course_parts', { ...row, course_id: c.id, sort: i });
      }
    });
  },
  /** Gives the same outline to other courses that have none yet. */
  async 'outline.copy'({ db, q }, p) {
    const parts = await q('SELECT name,marks,kind,tag_ids,keep,planned,sort FROM course_parts WHERE course_id=$1 ORDER BY sort,id', [int(p.course_id)]);
    if (!parts.length) throw new Oops('Save this outline first.');
    const [c] = await q('SELECT total_classes FROM courses WHERE id=$1', [int(p.course_id)]);
    const to = await q('SELECT id FROM courses c WHERE id=ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM course_parts x WHERE x.course_id=c.id)', [ints(p.to, 200)]);
    await db.tx(async (tq) => { for (const t of to) { await update(tq, 'courses', t.id, { total_classes: c.total_classes }); for (const x of parts) await insert(tq, 'course_parts', { ...x, course_id: t.id }); } });
    return { copied: to.length };
  },
  async 'course.delete'({ q }, p) { await q('DELETE FROM courses WHERE id=$1', [int(p.id)]); },

  // ---- tags, forms, texts, settings ----
  async 'tag.save'({ q }, p) {
    const row = { name: need(p.name, 'A tag name', 30), color: color(p.color), kind: oneOf(p.kind, ['class', 'exam', 'deadline', 'other'], 'other'), remind_days: ints(p.remind_days, 10).filter((d) => d >= 0 && d <= 30), groupable: !!p.groupable };
    if (p.id) await q('UPDATE tags SET name=$1,color=$2,kind=$3,remind_days=$4,groupable=$5 WHERE id=$6 AND owner_id IS NULL', [row.name, row.color, row.kind, JSON.stringify(row.remind_days), row.groupable, int(p.id)]);
    else {
      const [{ n }] = await q('SELECT COALESCE(max(sort),0)::int+1 AS n FROM tags WHERE owner_id IS NULL');
      await insert(q, 'tags', { ...row, sort: n });
    }
  },
  async 'tag.delete'({ q }, p) {
    const [{ n }] = await q('SELECT count(*)::int AS n FROM routine_items WHERE tag_id=$1', [int(p.id)]);
    if (n) throw new Oops(`${n} routine ${n === 1 ? 'entry uses' : 'entries use'} this tag. Change their tag first.`);
    await q('DELETE FROM tags WHERE id=$1 AND owner_id IS NULL', [int(p.id)]);
  },
  async 'tag.move'({ q }, p) { await q('UPDATE tags SET sort=x.o FROM unnest($1::int[]) WITH ORDINALITY AS x(id,o) WHERE tags.id=x.id AND tags.owner_id IS NULL', [ints(p.ids, 200)]); },
  async 'field.save'({ q }, p) {
    const row = {
      form: oneOf(p.form, ['routine', 'personal', 'course'], 'routine'), label: need(p.label, 'A field name', 60), type: oneOf(p.type, ['text', 'long', 'number', 'date', 'time', 'choice', 'checkbox', 'link'], 'text'),
      placeholder: str(p.placeholder, 200), tooltip: str(p.tooltip, 400), required: !!p.required, tag_ids: ints(p.tag_ids),
      options: (Array.isArray(p.options) ? p.options : []).map((o) => str(o, 80)).filter(Boolean).slice(0, 60),
    };
    if (row.type === 'choice' && !row.options.length) throw new Oops('Add at least one choice, one per line.');
    if (p.id) await update(q, 'form_fields', int(p.id), row);
    else {
      const [{ n }] = await q('SELECT COALESCE(max(sort),0)::int+1 AS n FROM form_fields WHERE form=$1', [row.form]);
      await insert(q, 'form_fields', { ...row, sort: n });
    }
  },
  async 'field.move'({ q }, p) { await q('UPDATE form_fields SET sort=x.o FROM unnest($1::int[]) WITH ORDINALITY AS x(id,o) WHERE form_fields.id=x.id', [ints(p.ids, 200)]); },
  async 'field.delete'({ q }, p) { await q('DELETE FROM form_fields WHERE id=$1', [int(p.id)]); },
  async 'field.rule'({ q }, p) {
    const s = await getSettings(q);
    const form = oneOf(p.form, ['routine', 'personal', 'course'], 'routine');
    const key = str(p.key, 40);
    if (!/^[a-z_]+$/.test(key)) throw new Oops('There is no such field.');
    const all = { ...s.form_rules, [form]: { ...(s.form_rules?.[form] || {}), [key]: { hidden: !!p.hidden, required: !!p.required && !p.hidden } } };
    await setSetting(q, 'form_rules', all);
  },
  async 'text.save'({ q }, p) {
    const key = str(p.key, 120);
    if (!/^[a-z0-9_.]+$/.test(key)) throw new Oops('There is no such text.');
    if (p.value === null || p.value === undefined) await q('DELETE FROM ui_texts WHERE key=$1', [key]);
    else await q('INSERT INTO ui_texts (key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [key, str(p.value, 1000)]);
  },
  async 'settings.save'({ q }, p) {
    if ('app_name' in p) await setSetting(q, 'app_name', need(p.app_name, 'A name', 30));
    if ('timezone' in p) {
      try { new Intl.DateTimeFormat('en', { timeZone: p.timezone }); } catch { throw new Oops('That time zone is not known. An example is Asia/Dhaka.'); }
      await setSetting(q, 'timezone', str(p.timezone, 60));
    }
    if ('week_start' in p) await setSetting(q, 'week_start', clamp(p.week_start, 0, 6, 0));
    if ('signup_open' in p) await setSetting(q, 'signup_open', !!p.signup_open);
    if ('attendance_min' in p) await setSetting(q, 'attendance_min', clamp(p.attendance_min, 0, 100, 75));
    if ('internal_marks' in p) await setSetting(q, 'internal_marks', clamp(p.internal_marks, 0, 100, 60));
    if ('grades' in p) {
      const g = (Array.isArray(p.grades) ? p.grades : []).slice(0, 20).map((x) => ({ min: num(x.min), letter: str(x.letter, 4), point: num(x.point) }));
      if (g.some((x) => x.min === null || x.min < 0 || x.min > 100 || !x.letter || x.point === null || x.point < 0)) throw new Oops('Every grade needs a lowest mark, a letter and a point.');
      g.sort((a, b) => b.min - a.min);
      if (new Set(g.map((x) => x.min)).size !== g.length || new Set(g.map((x) => x.letter)).size !== g.length) throw new Oops('Two grades have the same mark or letter.');
      if (g.length < 2 || g.at(-1).min !== 0) throw new Oops('The lowest grade has to start from 0.');
      await setSetting(q, 'grades', g);
    }
    if ('join_code' in p) await setSetting(q, 'join_code', str(p.join_code, 60));
  },
  async 'sample.load'({ db }) { await loadSample(db); },
  async 'sample.remove'({ db }) { await removeSample(db); },

  // ---- database ----
  async 'db.unlock'(ctx, p) {
    await limit(ctx.q, `unlock:${ctx.user.id}`, 8, 15);
    if (!(await checkPassword(String(p.password ?? ''), ctx.user.password_hash))) throw new Oops('Your password is not right.');
    await ctx.q("UPDATE sessions SET unlocked_until=now()+interval '20 minutes' WHERE token_hash=$1", [ctx.tokenHash]);
  },
  async 'db.tables'(ctx) {
    await unlocked(ctx);
    const out = [];
    for (const t of TABLES) if (!PRIVATE_TABLES.includes(t)) out.push({ name: t, rows: (await ctx.q(`SELECT count(*)::int AS n FROM ${t}`))[0].n });
    return { tables: out };
  },
  async 'db.rows'(ctx, p) {
    await unlocked(ctx);
    const t = table(p.table);
    const cols = await columns(ctx.q, t);
    const pk = cols.find((c) => c.pk).name;
    const find = str(p.find, 100);
    const where = find ? `WHERE x::text ILIKE '%' || $1 || '%'` : '';
    const args = find ? [find.replace(/[\\%_]/g, '\\$&')] : [];
    const page = clamp(p.page, 0, 100000, 0);
    const hide = t === 'app_settings' ? `${where ? ' AND' : 'WHERE'} key NOT IN (${HIDDEN_KEYS.map((k) => `'${k}'`).join(',')})` : '';
    const rows = await ctx.q(`SELECT x.* FROM ${t} x ${where} ${hide} ORDER BY x.${pk} LIMIT 51 OFFSET ${page * 50}`, args);
    return { columns: cols.map((c) => ({ ...c, locked: HIDDEN.has(c.name) })), pk, rows: mask(rows.slice(0, 50)), more: rows.length > 50 };
  },
  async 'db.save'(ctx, p) {
    await unlocked(ctx);
    const t = table(p.table);
    const cols = await columns(ctx.q, t);
    const pk = cols.find((c) => c.pk);
    const set = Object.entries(p.values || {}).map(([k, v]) => [cols.find((c) => c.name === k && !HIDDEN.has(k)), v]).filter(([c]) => c);
    if (!set.length) return;
    if (t === 'app_settings' && (HIDDEN_KEYS.includes(p.id) || HIDDEN_KEYS.includes(p.values?.key))) throw new Oops('That setting is kept by the app.');
    if (t === 'users' && int(p.id) === ctx.user.id && 'role' in p.values && p.values.role !== 'super') throw new Oops('You cannot remove your own SuperUser role.');
    const arg = (v) => (v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v));
    try {
      if (p.id === undefined || p.id === null) await ctx.q(`INSERT INTO ${t} (${set.map(([c]) => c.name).join(',')}) VALUES (${set.map(([c], i) => `$${i + 1}::text::${c.type}`).join(',')})`, set.map(([, v]) => arg(v)));
      else await ctx.q(`UPDATE ${t} SET ${set.map(([c], i) => `${c.name}=$${i + 1}::text::${c.type}`).join(',')} WHERE ${pk.name}=$${set.length + 1}::text::${pk.type}`, [...set.map(([, v]) => arg(v)), String(p.id)]);
    } catch (e) { throw new Oops(`The database said: ${e.message}`); }
  },
  async 'db.delete'(ctx, p) {
    await unlocked(ctx);
    const t = table(p.table);
    const pk = (await columns(ctx.q, t)).find((c) => c.pk);
    if (t === 'users' && int(p.id) === ctx.user.id) throw new Oops('You cannot delete your own account.');
    if (t === 'app_settings' && HIDDEN_KEYS.includes(p.id)) throw new Oops('That setting is kept by the app.');
    await ctx.q(`DELETE FROM ${t} WHERE ${pk.name}=$1::text::${pk.type}`, [String(p.id)]);
  },
  async 'db.sql'(ctx, p) {
    await unlocked(ctx);
    const sql = str(p.sql, 20000);
    if (!sql) throw new Oops('Write a statement first.');
    try {
      const r = await ctx.db.tx((q) => q.raw(sql)); // all statements run together, or none do
      const last = Array.isArray(r) ? r.at(-1) : r;
      const rows = last?.rows || [];
      return { rows: mask(rows.slice(0, 200)), total: rows.length, changed: last?.affectedRows ?? last?.rowCount ?? 0 };
    } catch (e) { throw new Oops(`The database said: ${e.message}`); }
  },
  async 'db.export'(ctx) {
    await unlocked(ctx);
    const out = { app: 'khata', version: SCHEMA_VERSION, made_at: new Date().toISOString(), tables: {} };
    for (const t of TABLES) out.tables[t] = await ctx.q(`SELECT * FROM ${t}`);
    return { backup: out };
  },
  async 'db.import'(ctx, p) {
    await unlocked(ctx);
    const b = p.backup;
    if (b?.app !== 'khata' || !b.tables?.users?.some((u) => u.role === 'super')) throw new Oops('That file is not a backup from this app.');
    try {
      await ctx.db.tx(async (q) => {
        await q.raw(`TRUNCATE ${TABLES.join(',')}, sessions RESTART IDENTITY CASCADE`);
        for (const t of TABLES) {
          const rows = b.tables[t] || [];
          if (rows.length) {
            const have = new Set((await columns(q, t)).map((c) => c.name));
            const keys = Object.keys(rows[0]).filter((k) => have.has(k)).map((k) => `"${k}"`).join(',');
            for (let i = 0; i < rows.length; i += 500) await q(`INSERT INTO ${t} (${keys}) SELECT ${keys} FROM jsonb_populate_recordset(NULL::${t}, $1::jsonb)`, [JSON.stringify(rows.slice(i, i + 500))]);
          }
          if (t !== 'app_settings' && t !== 'ui_texts') await q(`SELECT setval(pg_get_serial_sequence('${t}','id'), GREATEST((SELECT COALESCE(max(id),0) FROM ${t}),1), (SELECT count(*)>0 FROM ${t}))`);
        }
        // A backup from an older version is brought up to date right away.
        await upgrade(q, Number(b.tables.app_settings?.find((r) => r.key === 'schema_version')?.value) || 1);
        await setSetting(q, 'schema_version', SCHEMA_VERSION);
      });
    } catch (e) { throw new Oops(`Nothing was changed. The database said: ${e.message}`); }
    return { signed_out: true };
  },
};
