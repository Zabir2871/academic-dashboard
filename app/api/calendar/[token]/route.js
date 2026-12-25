// The live calendar feed. Google Calendar and Apple Calendar read this address again by themselves.
import { getDb, getSettings } from '../../../../lib/db.js';
import { academic } from '../../../../lib/data.js';
import { makeIcs } from '../../../../shared/calendar.js';
import { addDays, expand, nowIn } from '../../../../shared/schedule.js';

export const dynamic = 'force-dynamic';

export async function GET(req, { params }) {
  const token = (await params).token.replace(/\.ics$/, '');
  const { q } = await getDb();
  const [u] = token.length > 20 ? await q('SELECT * FROM users WHERE cal_token=$1 AND NOT disabled', [token]) : [];
  if (!u) return new Response('This calendar link no longer works.', { status: 404 });
  const [settings, semesters, tags, a, study] = await Promise.all([
    getSettings(q), q('SELECT * FROM semesters'), q('SELECT * FROM tags'), academic(q, u),
    q('SELECT * FROM study_sessions WHERE user_id=$1 AND NOT skipped', [u.id]),
  ]);
  const { date: today } = nowIn(settings.timezone);
  const tag = new Map(tags.map((t) => [t.id, t]));
  const course = new Map(a.courses.map((c) => [c.id, c]));
  const events = expand({ ...a, semesters }, addDays(today, -30), addDays(today, 150)).map((o) => {
    const t = tag.get(o.tag_id);
    const c = course.get(o.course_id);
    const name = c ? c.short || c.code || c.title : '';
    return { uid: `i${o.item_id}-${o.orig_date}`, title: [name, o.title || (t?.kind === 'class' ? '' : t?.name)].filter(Boolean).join(' ') || t?.name || 'Event', date: o.date, start: o.start, end: o.end, room: o.room, details: [c?.title, c?.instructor, o.item.details, o.change_note].filter(Boolean).join('\n'), cancelled: o.cancelled, alarms: t?.kind === 'class' ? [15] : [1440, 60] };
  });
  if (new URL(req.url).searchParams.get('study') !== '0') for (const s of study) if (s.start_time) events.push({ uid: `s${s.id}`, title: s.title, date: s.date, start: s.start_time, end: s.end_time, alarms: [5] });
  return new Response(makeIcs(events, { name: `${settings.app_name}: ${u.nickname}`, tz: settings.timezone }), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="routine.ics"', 'Cache-Control': 'private, max-age=900' } });
}
