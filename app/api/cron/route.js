// Runs twice a day (see vercel.json). Each half runs once per day, however often it is called.
import { getDb, getSettings, setSetting } from '../../../lib/db.js';
import { academic, refreshPlan, upcoming } from '../../../lib/data.js';
import { push } from '../../../lib/notify.js';
import { addDays, clock, expand, nowIn, toMin, toTime } from '../../../shared/schedule.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const addMin = (t, n) => toTime(Math.max(0, toMin(t) + n));

export async function GET(req) {
  if (process.env.CRON_SECRET && req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return new Response('No', { status: 401 });
  const db = await getDb();
  const { q } = db;
  const settings = await getSettings(q);
  const { date: today, time } = nowIn(settings.timezone);
  // Optional, for study reminders on time: call /api/cron?job=now every few minutes from a free cron service.
  if (new URL(req.url).searchParams.get('job') === 'now') {
    const soon = toTime(Math.min(1439, toMin(time) + 10));
    const due = await q("UPDATE study_sessions s SET pushed=true FROM users u WHERE u.id=s.user_id AND NOT u.disabled AND s.date=$1 AND s.start_time>=$2 AND s.start_time<=$3 AND s.notify AND NOT s.done AND NOT s.skipped AND NOT s.pushed RETURNING s.user_id,s.title,s.start_time,s.id", [today, addMin(time, -10), soon]);
    return Response.json({ ok: true, sent: await push(q, due.map((s) => ({ user_id: s.user_id, title: s.title, body: `Study time at ${clock(s.start_time)}`, url: `/#/focus/${s.id}`, tag: 'study' }))) });
  }
  const part = time < '12:00' ? 'morning' : 'evening';
  const claimed = await db.tx(async (tq) => {
    await tq('SELECT pg_advisory_xact_lock(724535)');
    const [r] = await tq('SELECT value FROM app_settings WHERE key=$1', [`last_${part}`]);
    if (r?.value === today) return false;
    await setSetting(tq, `last_${part}`, today);
    return true;
  });
  if (!claimed) return Response.json({ ok: true, already: part });

  const [semesters, tags, users] = await Promise.all([
    q('SELECT * FROM semesters'), q('SELECT * FROM tags'),
    q('SELECT * FROM users WHERE NOT disabled AND semester_id IS NOT NULL AND EXISTS (SELECT 1 FROM push_subs p WHERE p.user_id=users.id)'),
  ]);
  const kind = new Map(tags.map((t) => [t.id, t.kind]));
  const messages = [];
  const work = async () => {
    for (let u = users.pop(); u; u = users.pop()) {
      try {
        const a = await academic(q, u);
        const mine = tags.filter((t) => !t.owner_id || t.owner_id === u.id);
        await refreshPlan(q, u, a, mine, semesters, settings);
        for (const n of await upcoming(q, u, a, mine, semesters, today)) messages.push({ user_id: u.id, title: n.title, body: n.body, url: `/#/item/${n.item_id}/${n.item_date}`, plan: `/#/item/${n.item_id}/${n.item_date}/plan`, tag: `up${n.item_id}` });
        if (u.prefs?.[part] === false) continue;
        const day = part === 'morning' ? today : addDays(today, 1);
        const study = (await q('SELECT start_time,end_time FROM study_sessions WHERE user_id=$1 AND date=$2 AND notify AND NOT done AND NOT skipped ORDER BY start_time', [u.id, day])).filter((s) => s.start_time);
        const list = expand({ ...a, semesters }, day, day).filter((o) => !o.cancelled && !o.personal && kind.get(o.tag_id) === 'class');
        if (!list.length && !study.length) continue;
        const names = list.map((o) => { const c = a.courses.find((x) => x.id === o.course_id); return `${c?.short || c?.code || o.title} ${clock(o.start, u.prefs?.h24)}`; });
        messages.push({ user_id: u.id, title: `${part === 'morning' ? 'Today' : 'Tomorrow'}: ${[list.length && `${list.length} ${list.length === 1 ? 'class' : 'classes'}`, study.length && `${study.length} study ${study.length === 1 ? 'session' : 'sessions'}`].filter(Boolean).join(', ')}`, body: [...names, study.length && `Study from ${clock(study[0].start_time, u.prefs?.h24)}`].filter(Boolean).join(', '), url: '/', tag: 'day' });
      } catch (e) { console.error('cron', u.id, e.message); }
    }
  };
  await Promise.all([work(), work(), work()]);
  const sent = await push(q, messages);
  await q("DELETE FROM notifications WHERE created_at<now()-interval '120 days'");
  await q('DELETE FROM chat_outbox WHERE expires_at<now()');
  await q('DELETE FROM study_carry WHERE from_date<$1', [addDays(today, -30)]);
  await q('DELETE FROM attempts WHERE reset_at<now()');
  return Response.json({ ok: true, part, sent });
}
