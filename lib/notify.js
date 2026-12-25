// Notices inside the app and push messages to the phone's notification bar.
import { diffDays, niceDate, span } from '../shared/schedule.js';
import { getSettings, setSetting } from './db.js';

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
export function validEndpoint(e) {
  try { const u = new URL(e); return u.protocol === 'https:' && PUSH_HOSTS.some((r) => r.test(u.hostname)); } catch { return false; }
}

export async function ensureVapid(q) {
  const s = await getSettings(q);
  if (s.vapid) return s.vapid;
  const m = await import('web-push');
  const webpush = m.default?.sendNotification ? m.default : m;
  await q('INSERT INTO app_settings (key,value) VALUES (\'vapid\',$1) ON CONFLICT (key) DO NOTHING', [JSON.stringify(webpush.generateVAPIDKeys())]);
  return (await getSettings(q)).vapid;
}

/** messages: [{user_id,title,body,url,tag,plan}] */
export async function push(q, messages) {
  if (!messages.length) return 0;
  const subs = await q('SELECT * FROM push_subs WHERE user_id=ANY($1::int[])', [[...new Set(messages.map((m) => m.user_id))]]);
  if (!subs.length) return 0;
  const m = await import('web-push');
  const webpush = m.default?.sendNotification ? m.default : m;
  const keys = await ensureVapid(q);
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const opts = { vapidDetails: { subject: host ? `https://${host}` : 'mailto:khata@example.com', publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 43200, timeout: 8000 };
  const jobs = [];
  for (const m of messages) for (const s of subs) if (s.user_id === m.user_id) jobs.push([s, m]);
  let sent = 0;
  const work = async () => {
    for (let j = jobs.pop(); j; j = jobs.pop()) {
      const [s, m] = j;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title: m.title, body: m.body, url: m.url || '/', tag: m.tag, plan: m.plan }), opts);
        sent++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await q('DELETE FROM push_subs WHERE id=$1', [s.id]).catch(() => {});
      }
    }
  };
  await Promise.all(Array.from({ length: 12 }, work));
  return sent;
}

/** Everyone a routine change affects. */
export function audience(q, semesterId, courseId) {
  return q(`SELECT u.id FROM users u WHERE NOT u.disabled AND u.semester_id=$1 AND ($2::int IS NULL OR EXISTS (SELECT 1 FROM courses c WHERE c.id=$2 AND c.kind='core')
    OR EXISTS (SELECT 1 FROM enrollments e WHERE e.course_id=$2 AND e.user_id=u.id))`, [semesterId, courseId]);
}

export async function tell(q, userIds, n, except) {
  const ids = userIds.filter((id) => id !== except);
  if (!ids.length) return [];
  await q('INSERT INTO notifications (user_id,type,title,body,item_id,item_date,link) SELECT x,$2,$3,$4,$5,$6,$7 FROM unnest($1::int[]) AS x', [ids, n.type, n.title, n.body || '', n.item_id || null, n.item_date || null, n.link || null]);
  return ids.map((user_id) => ({ user_id, title: n.title, body: n.body || '', url: n.link ? `/#/${n.link}` : n.item_id && n.item_date ? `/#/item/${n.item_id}/${n.item_date}` : '/#/notifications', plan: n.plan ? `/#/item/${n.item_id}/${n.item_date}/plan` : undefined }));
}

export const label = (o, tag, course) => [course?.short || course?.code, o.title || tag?.name].filter(Boolean).join(' ') || 'Event';

export function reminderFor(o, tag, course, today) {
  if (!tag || !Array.isArray(tag.remind_days)) return null;
  const left = diffDays(today, o.date);
  // The nearest reminder day already reached, so someone who opens the app late still gets one.
  const step = [...tag.remind_days].sort((a, b) => a - b).find((d) => d >= left);
  if (step === undefined) return null;
  const when = left === 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`;
  const extra = o.title && tag.name && !o.title.toLowerCase().includes(tag.name.toLowerCase()) ? ` (${tag.name})` : '';
  return { title: `${label(o, tag, course)}${extra} is ${when}`, body: `${niceDate(o.date)}, ${span(o.start, o.end)}${o.room ? `, ${o.room}` : ''}`, dedupe: `up:${o.key}:${o.date}:${step}` };
}

export { setSetting };
