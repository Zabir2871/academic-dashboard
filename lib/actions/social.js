// Groups and their announcements, mail, shared files and announcements.
import { insert, update } from '../db.js';
import { GROUPS, announcementsFor, canManage } from '../data.js';
import { addDays, niceDate, nowIn, toMin, toTime } from '../../shared/schedule.js';
import { spread } from '../../shared/planner.js';
import { getSettings } from '../db.js';
import { audience, push, tell } from '../notify.js';
import { Oops, clamp, date, int, ints, limit, need, str, time, url } from '../util.js';
import { guard } from './routine.js';

const takes = (q, userId, courseId) => q(`SELECT 1 AS x FROM users u JOIN courses c ON c.id=$2 AND c.semester_id=u.semester_id WHERE u.id=$1 AND NOT u.disabled
  AND (c.kind='core' OR EXISTS (SELECT 1 FROM enrollments e WHERE e.course_id=c.id AND e.user_id=u.id))`, [userId, courseId]).then((r) => !!r.length);

async function load(ctx, id) {
  const [g] = await ctx.q('SELECT g.*, c.short, c.code, c.title AS course_title FROM groups g JOIN courses c ON c.id=g.course_id WHERE g.id=$1', [int(id)]);
  if (!g) throw new Oops('That group no longer exists.', 404);
  const [m] = await ctx.q('SELECT status FROM group_members WHERE group_id=$1 AND user_id=$2', [g.id, ctx.user.id]);
  return { ...g, mine: m?.status, leads: g.leader_id === ctx.user.id, manages: canManage(ctx.user, g.semester_id), label: `Group ${g.number}, ${g.short || g.code || g.course_title}` };
}
const lead = (g) => { if (!g.leads && !g.manages) throw new Oops('Only the group leader can do this.', 403); };
async function room(q, g, userId) {
  const [{ n }] = await q("SELECT count(*)::int AS n FROM group_members WHERE group_id=$1 AND status='member'", [g.id]);
  if (n >= g.max_size) throw new Oops(`This group is full. It takes ${g.max_size} people.`);
  const [other] = await q("SELECT g.number FROM groups g JOIN group_members m ON m.group_id=g.id AND m.status='member' WHERE m.user_id=$1 AND g.course_id=$2 AND g.item_id IS NOT DISTINCT FROM $3 AND g.id<>$4", [userId, g.course_id, g.item_id, g.id]);
  if (other) throw new Oops(`Already in Group ${other.number} for this course. Leave that group first.`);
}
async function notifyUsers(ctx, ids, n) {
  const msgs = await tell(ctx.q, ids, n, ctx.user.id);
  ctx.later(() => push(ctx.q, msgs));
}
const nextNumber = async (q, courseId, itemId) => (await q('SELECT COALESCE(max(number),0)::int+1 AS n FROM groups WHERE course_id=$1 AND item_id IS NOT DISTINCT FROM $2', [courseId, itemId]))[0].n;

const cleanLinks = (l) => (Array.isArray(l) ? l : []).slice(0, 10).map((x) => ({ label: str(x.label, 80), url: url(x.url) })).filter((x) => x.url);
const release = (q, from, to) => q('UPDATE mail_to t SET held=false FROM mails m WHERE m.id=t.mail_id AND t.held AND m.from_id=$1 AND t.user_id=$2', [from, to]);
const dropHeld = (q, from, to) => q('DELETE FROM mail_to t USING mails m WHERE m.id=t.mail_id AND t.held AND m.from_id=$1 AND t.user_id=$2', [from, to]);

export const social = {
  // ---- groups ----
  async 'groups.load'({ q, user }, p) {
    const sem = int(p.semester_id) ?? user.semester_id;
    const manage = canManage(user, sem);
    if (sem !== user.semester_id && !manage) throw new Oops('You can only see groups of your own semester.', 403);
    const groups = await q(`${GROUPS} JOIN courses c ON c.id=g.course_id WHERE g.semester_id=$1 AND ($3 OR c.kind='core' OR EXISTS (SELECT 1 FROM enrollments e WHERE e.course_id=c.id AND e.user_id=$2)) ORDER BY g.course_id,g.item_id NULLS FIRST,g.number`, [sem, user.id, manage]);
    // People who asked or were invited are only shown to the leader, the CR and themselves.
    for (const g of groups) if (!manage && g.leader_id !== user.id) g.members = g.members.filter((m) => m.status === 'member' || m.user_id === user.id);
    return { groups };
  },
  async 'group.save'(ctx, p) {
    const { q, user } = ctx;
    const row = { name: str(p.name, 60), max_size: clamp(p.max_size, 2, 60, 5) };
    if (p.id) {
      const g = await load(ctx, p.id);
      lead(g);
      await update(q, 'groups', g.id, row);
      return { id: g.id };
    }
    const course = int(p.course_id);
    const [c] = await q('SELECT * FROM courses WHERE id=$1', [course]);
    if (!c || !(await takes(q, user.id, course))) throw new Oops('Pick one of your courses.');
    const [item] = int(p.item_id) ? await q('SELECT * FROM routine_items WHERE id=$1 AND course_id=$2 AND owner_id IS NULL AND group_id IS NULL AND group_work', [int(p.item_id), course]) : [null];
    if (int(p.item_id) && !item) throw new Oops('That assignment is not group work any more.');
    if (item?.group_size) row.max_size = item.group_size;
    return ctx.db.tx(async (tq) => {
      await tq('SELECT pg_advisory_xact_lock(724600, $1::int)', [course]);
      const base = { ...row, semester_id: c.semester_id, course_id: course, item_id: item?.id ?? null, leader_id: user.id };
      await room(tq, { ...base, id: 0 }, user.id);
      const g = await insert(tq, 'groups', { ...base, number: await nextNumber(tq, course, base.item_id) });
      await insert(tq, 'group_members', { group_id: g.id, user_id: user.id, status: 'member' });
      return { id: g.id };
    });
  },
  async 'group.ask'(ctx, p) {
    const g = await load(ctx, p.id);
    if (g.mine === 'member') return;
    if (!(await takes(ctx.q, ctx.user.id, g.course_id))) throw new Oops('This group is for another course.', 403);
    if (g.mine === 'invited') return social['group.answer'](ctx, { id: g.id, ok: true });
    await room(ctx.q, g, ctx.user.id);
    await ctx.q("INSERT INTO group_members (group_id,user_id,status) VALUES ($1,$2,'asked') ON CONFLICT DO NOTHING", [g.id, ctx.user.id]);
    if (g.leader_id) await notifyUsers(ctx, [g.leader_id], { type: 'group', title: `${ctx.user.nickname} asks to join ${g.label}`, body: 'Open the group to accept.', link: `groups/${g.id}` });
  },
  async 'group.invite'(ctx, p) {
    const g = await load(ctx, p.id);
    lead(g);
    const id = int(p.user_id);
    if (!(await takes(ctx.q, id, g.course_id))) throw new Oops('That person does not take this course.');
    await room(ctx.q, g, id);
    const [m] = await ctx.q('SELECT status FROM group_members WHERE group_id=$1 AND user_id=$2', [g.id, id]);
    if (m?.status === 'asked' || (g.manages && !g.leads)) { // they already asked, or the CR puts them in
      await ctx.q("INSERT INTO group_members (group_id,user_id,status) VALUES ($1,$2,'member') ON CONFLICT (group_id,user_id) DO UPDATE SET status='member'", [g.id, id]);
      await notifyUsers(ctx, [id], { type: 'group', title: `You are in ${g.label}`, link: `groups/${g.id}` });
    } else {
      await ctx.q("INSERT INTO group_members (group_id,user_id,status) VALUES ($1,$2,'invited') ON CONFLICT DO NOTHING", [g.id, id]);
      await notifyUsers(ctx, [id], { type: 'group', title: `${ctx.user.nickname} invites you to ${g.label}`, body: 'Open the group to answer.', link: `groups/${g.id}` });
    }
  },
  /** The leader answers someone who asked, or an invited person answers for themselves. */
  async 'group.answer'(ctx, p) {
    const g = await load(ctx, p.id);
    const id = int(p.user_id) ?? ctx.user.id;
    const self = id === ctx.user.id;
    if (!self) lead(g);
    const [m] = await ctx.q('SELECT * FROM group_members WHERE group_id=$1 AND user_id=$2', [g.id, id]);
    if (!m || m.status !== (self ? 'invited' : 'asked')) throw new Oops('That request was already answered.', 404);
    if (!p.ok) { await ctx.q('DELETE FROM group_members WHERE id=$1', [m.id]); return; }
    await ctx.db.tx(async (tq) => {
      await tq('SELECT pg_advisory_xact_lock(724600, $1::int)', [g.course_id]);
      await room(tq, g, id);
      await tq("UPDATE group_members SET status='member' WHERE id=$1", [m.id]);
      await tq("DELETE FROM group_members x USING groups h WHERE x.group_id=h.id AND x.user_id=$1 AND x.status<>'member' AND h.course_id=$2 AND h.item_id IS NOT DISTINCT FROM $3", [id, g.course_id, g.item_id]);
    });
    await notifyUsers(ctx, [self ? g.leader_id : id].filter(Boolean), { type: 'group', title: self ? `${ctx.user.nickname} joined ${g.label}` : `You are in ${g.label}`, link: `groups/${g.id}` });
  },
  async 'group.remove'(ctx, p) {
    const g = await load(ctx, p.id);
    const id = int(p.user_id) ?? ctx.user.id;
    if (id !== ctx.user.id) lead(g);
    await ctx.db.tx(async (tq) => {
      await tq('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [g.id, id]);
      const [next] = await tq("SELECT user_id FROM group_members WHERE group_id=$1 AND status='member' ORDER BY id LIMIT 1", [g.id]);
      if (!next) await tq('DELETE FROM groups WHERE id=$1', [g.id]);
      else if (g.leader_id === id || !g.leader_id) await tq('UPDATE groups SET leader_id=$1 WHERE id=$2', [next.user_id, g.id]);
    });
  },
  async 'group.leader'(ctx, p) {
    const g = await load(ctx, p.id);
    lead(g);
    const [m] = await ctx.q("SELECT 1 AS x FROM group_members WHERE group_id=$1 AND user_id=$2 AND status='member'", [g.id, int(p.user_id)]);
    if (!m) throw new Oops('The leader has to be a member of the group.');
    await update(ctx.q, 'groups', g.id, { leader_id: int(p.user_id) });
    await notifyUsers(ctx, [int(p.user_id)], { type: 'group', title: `You now lead ${g.label}`, link: `groups/${g.id}` });
  },
  /** The CR can set the number. If another group has it, the two swap. */
  async 'group.number'(ctx, p) {
    const g = await load(ctx, p.id);
    if (!g.manages) throw new Oops('Only the CR can change group numbers.', 403);
    const n = clamp(p.number, 1, 999, g.number);
    await ctx.db.tx(async (tq) => {
      await tq('UPDATE groups SET number=$1 WHERE course_id=$2 AND item_id IS NOT DISTINCT FROM $3 AND number=$4 AND id<>$5', [g.number, g.course_id, g.item_id, n, g.id]);
      await update(tq, 'groups', g.id, { number: n });
    });
  },
  async 'group.delete'(ctx, p) {
    const g = await load(ctx, p.id);
    lead(g);
    await ctx.q('DELETE FROM groups WHERE id=$1', [g.id]);
  },
  /** Night prep: the leader picks the nights, everyone in the group gets them in the routine. */
  async 'group.prep'(ctx, p) {
    const g = await load(ctx, p.id);
    if (!g.leads) throw new Oops('Only the group leader can do this.', 403);
    const today = nowIn((await getSettings(ctx.q)).timezone).date;
    if (p.remove) { await ctx.q('DELETE FROM routine_items WHERE group_id=$1 AND prep AND date>=$2', [g.id, today]); return; }
    const due = date(p.due);
    const start = time(p.start);
    if (!due || due <= today) throw new Oops('Pick a due date after today.');
    if (!start) throw new Oops('Pick when the nights start.');
    const minutes = clamp(p.minutes, 15, 360, 90);
    const end = toTime(Math.min(1439, toMin(start) + minutes));
    if (end <= start) throw new Oops('Start a little earlier, so the night ends before midnight.');
    const nights = clamp(p.nights, 1, 21, 3);
    const days = [];
    for (let i = nights; i >= 1; i--) if (addDays(due, -i) >= today) days.push(addDays(due, -i));
    const parts = spread(str(p.parts, 3000).split('\n').map((x) => x.trim()).filter(Boolean), days.length);
    await ctx.db.tx(async (tq) => {
      let [tag] = await tq("SELECT id FROM tags WHERE owner_id IS NULL AND lower(name)='group' LIMIT 1");
      if (!tag) tag = await insert(tq, 'tags', { name: 'Group', color: 'indigo', kind: 'other', sort: 99 });
      await tq('DELETE FROM routine_items WHERE group_id=$1 AND prep AND date>=$2', [g.id, today]);
      for (const [i, d] of days.entries()) await insert(tq, 'routine_items', { group_id: g.id, course_id: g.course_id, tag_id: tag.id, title: `Group prep ${i + 1} of ${days.length}`, repeat: 'once', date: d, start_time: start, end_time: end, room: str(p.room, 80), link: url(p.link), details: parts[i]?.join('\n') || '', prep: true, created_on: today, created_by: ctx.user.id });
    });
    const ids = (await ctx.q("SELECT user_id FROM group_members WHERE group_id=$1 AND status='member'", [g.id])).map((r) => r.user_id);
    if (p.notify !== false) await notifyUsers(ctx, ids, { type: 'group', title: `Night prep for ${g.label}`, body: `${days.length} ${days.length === 1 ? 'night' : 'nights'} from ${niceDate(days[0])}, starting ${start}`, link: `groups/${g.id}` });
    return { nights: days.length };
  },

  // ---- group announcements ----
  async 'group.posts'(ctx, p) {
    const g = await load(ctx, p.id);
    if (g.mine !== 'member') throw new Oops('Only members can read these.', 403);
    return { posts: await ctx.q('SELECT p.*, u.nickname, u.name FROM group_posts p JOIN users u ON u.id=p.user_id WHERE p.group_id=$1 ORDER BY p.pinned DESC, p.created_at DESC, p.id DESC LIMIT 300', [g.id]) };
  },
  async 'group.post'(ctx, p) {
    const { q, user } = ctx;
    const old = p.id ? (await q('SELECT * FROM group_posts WHERE id=$1', [int(p.id)]))[0] : null;
    if (p.id && !old) throw new Oops('That was already deleted.', 404);
    const g = await load(ctx, old ? old.group_id : p.group_id);
    if (g.mine !== 'member') throw new Oops('You are not in this group.', 403);
    if (old && 'pin' in p) { if (!g.leads) throw new Oops('Only the group leader can pin.', 403); await update(q, 'group_posts', old.id, { pinned: !!p.pin }); return; }
    if (old && old.user_id !== user.id) throw new Oops('Only the person who wrote this can change it.', 403);
    const row = { title: need(p.title, 'A title', 120), body: str(p.body, 5000), links: cleanLinks(p.links) };
    if (old) { await update(q, 'group_posts', old.id, { ...row, updated_at: new Date() }); return; }
    await limit(q, `gpost:${user.id}`, 30, 60);
    await insert(q, 'group_posts', { ...row, group_id: g.id, user_id: user.id });
    if (p.notify !== false) await notifyUsers(ctx, (await q("SELECT user_id FROM group_members WHERE group_id=$1 AND status='member'", [g.id])).map((r) => r.user_id), { type: 'group', title: `${g.label}: ${row.title}`, body: `From ${user.nickname}${row.body ? `. ${row.body.slice(0, 160)}` : ''}`, link: `groups/${g.id}` });
  },
  async 'group.post.delete'(ctx, p) {
    const [x] = await ctx.q('SELECT * FROM group_posts WHERE id=$1', [int(p.id)]);
    if (!x) return;
    const g = await load(ctx, x.group_id);
    if (g.mine !== 'member' || (x.user_id !== ctx.user.id && !g.leads)) throw new Oops('Only the person who wrote this or the group leader can delete it.', 403);
    await ctx.q('DELETE FROM group_posts WHERE id=$1', [x.id]);
  },

  // ---- people and mail ----
  async 'people.load'({ q, user }) {
    if (!user.semester_id) return { people: [] };
    return { people: await q(`SELECT u.id,u.name,u.nickname,u.class_id,u.role='cr' AS cr, COALESCE((SELECT jsonb_agg(e.course_id) FROM enrollments e WHERE e.user_id=u.id AND e.semester_id=u.semester_id),'[]'::jsonb) AS picks
      FROM users u WHERE u.semester_id=$1 AND NOT u.disabled AND u.id<>$2 ORDER BY u.name`, [user.semester_id, user.id]) };
  },
  /** Mail to one or more people. The first mail to someone waits until they accept the sender. */
  async 'mail.send'(ctx, p) {
    const { q, user } = ctx;
    const row = { subject: need(p.subject, 'A subject', 160), body: need(p.body, 'A message', 10000) };
    const to = ints(p.to, 20).filter((x) => x !== user.id);
    if (!to.length) throw new Oops('Pick who gets it.');
    const people = await q('SELECT id,nickname,semester_id FROM users WHERE id=ANY($1::int[]) AND NOT disabled', [to]);
    if (people.length !== to.length) throw new Oops('One of those accounts no longer exists.');
    const links = await q('SELECT * FROM chat_links WHERE (from_id=$1 AND to_id=ANY($2::int[])) OR (to_id=$1 AND from_id=ANY($2::int[]))', [user.id, to]);
    const plan = people.map((u) => {
      const l = links.find((x) => x.from_id === u.id || x.to_id === u.id);
      if (l?.status === 'accepted') return { u };
      if (l?.status === 'blocked') throw new Oops(l.blocked_by === user.id ? `You blocked ${u.nickname}. Unblock them first.` : `${u.nickname} is not taking mail from you.`);
      if (l?.status === 'pending' && l.to_id === user.id) return { u, accept: l.id };
      if (l?.status === 'pending') throw new Oops(`${u.nickname} has not accepted your first mail yet. You can write again once they do.`);
      if (l?.status === 'declined' && l.from_id === user.id && Date.now() - new Date(l.changed_at) < 7 * 86400e3) throw new Oops(`${u.nickname} said no to your last mail. You can try again after a week.`);
      if (u.semester_id === null || u.semester_id !== user.semester_id) throw new Oops('You can only write to people in your semester.', 403);
      return { u, first: true, old: l?.id };
    });
    await limit(q, `mail:${user.id}`, 40, 60);
    if (plan.some((x) => x.first)) await limit(q, `mailnew:${user.id}`, 20, 60);
    const [parent] = int(p.reply_to) ? await q('SELECT m.id,m.thread_id FROM mails m WHERE m.id=$1 AND (m.from_id=$2 OR EXISTS (SELECT 1 FROM mail_to t WHERE t.mail_id=m.id AND t.user_id=$2 AND NOT t.held))', [int(p.reply_to), user.id]) : [null];
    const id = await ctx.db.tx(async (tq) => {
      const m = await insert(tq, 'mails', { ...row, from_id: user.id, thread_id: parent?.thread_id ?? null });
      if (!parent) await update(tq, 'mails', m.id, { thread_id: m.id });
      for (const x of plan) {
        if (x.accept) { await tq("UPDATE chat_links SET status='accepted', changed_at=now() WHERE id=$1", [x.accept]); await release(tq, x.u.id, user.id); }
        if (x.first) { if (x.old) await tq('DELETE FROM chat_links WHERE id=$1', [x.old]); await insert(tq, 'chat_links', { from_id: user.id, to_id: x.u.id }); }
        await insert(tq, 'mail_to', { mail_id: m.id, user_id: x.u.id, held: !!x.first });
      }
      return parent?.thread_id ?? m.id;
    });
    const known = plan.filter((x) => !x.first).map((x) => x.u.id);
    const fresh = plan.filter((x) => x.first).map((x) => x.u.id);
    if (known.length) await notifyUsers(ctx, known, { type: 'mail', title: `Mail from ${user.nickname}`, body: row.subject, link: `mail/${id}` });
    if (fresh.length) await notifyUsers(ctx, fresh, { type: 'mail', title: `${user.nickname} wants to write to you`, body: 'Accept to read the mail.', link: 'mail' });
    return { thread: id, waiting: fresh.length };
  },
  /** Everything in the mailbox. Loaded when the Mail page opens, never in the background. */
  async 'mail.load'({ q, user }) {
    const [mails, links] = await Promise.all([
      q(`SELECT m.id,m.thread_id,m.from_id,m.subject,m.body,m.sent_at,f.nickname AS from_nick,f.name AS from_name, me.read_at, me.id IS NOT NULL AS received,
          (SELECT jsonb_agg(jsonb_build_object('id',u.id,'nickname',u.nickname,'name',u.name,'held',t.held AND m.from_id=$1) ORDER BY t.id) FROM mail_to t JOIN users u ON u.id=t.user_id WHERE t.mail_id=m.id) AS receivers
        FROM mails m JOIN users f ON f.id=m.from_id LEFT JOIN mail_to me ON me.mail_id=m.id AND me.user_id=$1 AND NOT me.held AND NOT me.deleted
        WHERE me.id IS NOT NULL OR (m.from_id=$1 AND NOT m.sender_deleted) ORDER BY m.sent_at DESC, m.id DESC LIMIT 300`, [user.id]),
      q(`SELECT l.id,l.status,l.from_id=$1 AS mine,l.changed_at,u.id AS user_id,u.name,u.nickname,u.class_id FROM chat_links l JOIN users u ON u.id=CASE WHEN l.from_id=$1 THEN l.to_id ELSE l.from_id END
        WHERE (l.from_id=$1 OR l.to_id=$1) AND (l.status IN ('pending','accepted') OR (l.status='blocked' AND l.blocked_by=$1)) ORDER BY l.changed_at DESC`, [user.id]),
    ]);
    return { mails, links };
  },
  async 'mail.read'({ q, user }, p) {
    await q('UPDATE mail_to SET read_at=now() WHERE user_id=$1 AND NOT held AND read_at IS NULL AND mail_id IN (SELECT id FROM mails WHERE thread_id=$2)', [user.id, int(p.thread)]);
    await q('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND link=$2 AND read_at IS NULL', [user.id, `mail/${int(p.thread)}`]);
  },
  /** Removes a whole conversation from this person's mailbox. The other person keeps their copy. */
  async 'mail.delete'({ q, user }, p) {
    const t = int(p.thread);
    await q('UPDATE mail_to SET deleted=true, read_at=COALESCE(read_at,now()) WHERE user_id=$1 AND NOT held AND mail_id IN (SELECT id FROM mails WHERE thread_id=$2)', [user.id, t]);
    await q('UPDATE mails SET sender_deleted=true WHERE from_id=$1 AND thread_id=$2', [user.id, t]);
    await q('DELETE FROM mails m WHERE m.thread_id=$1 AND m.sender_deleted AND NOT EXISTS (SELECT 1 FROM mail_to x WHERE x.mail_id=m.id AND NOT x.deleted)', [t]);
  },
  async 'mail.answer'({ q, db, user }, p) {
    const [l] = await q('SELECT * FROM chat_links WHERE id=$1 AND (from_id=$2 OR to_id=$2)', [int(p.id), user.id]);
    if (!l) throw new Oops('That request is gone.', 404);
    const other = l.from_id === user.id ? l.to_id : l.from_id;
    await db.tx(async (tq) => {
      const set = (status, by = null) => tq('UPDATE chat_links SET status=$1, blocked_by=$2, changed_at=now() WHERE id=$3', [status, by, l.id]);
      if (p.answer === 'accept' && l.status === 'pending' && l.to_id === user.id) { await set('accepted'); await release(tq, other, user.id); }
      else if (p.answer === 'decline' && l.status === 'pending' && l.to_id === user.id) { await set('declined'); await dropHeld(tq, other, user.id); }
      else if (p.answer === 'block' && l.status !== 'blocked') { await set('blocked', user.id); await dropHeld(tq, other, user.id); await dropHeld(tq, user.id, other); }
      else if (p.answer === 'unblock' && l.status === 'blocked' && l.blocked_by === user.id) await tq('DELETE FROM chat_links WHERE id=$1', [l.id]);
      else throw new Oops('That request was already answered.');
    });
  },

  // ---- files ----
  async 'files.load'({ q, user }, p) {
    const sem = int(p.semester_id);
    if (!canManage(user, sem) && !(sem === null && user.role === 'super')) throw new Oops('You can only see files of your own courses.', 403);
    const [courses, files] = await Promise.all([
      q('SELECT * FROM courses WHERE ($1::int IS NULL OR semester_id=$1) ORDER BY semester_id,sort,id', [sem]),
      q('SELECT f.* FROM files f JOIN courses c ON c.id=f.course_id WHERE ($1::int IS NULL OR c.semester_id=$1) AND (f.owner_id IS NULL OR f.owner_id=$2) ORDER BY f.course_id,f.title', [sem, user.id]),
    ]);
    return { courses, files };
  },
  async 'file.save'(ctx, p) {
    const { q, user } = ctx;
    const [c] = await q('SELECT * FROM courses WHERE id=$1', [int(p.course_id)]);
    if (!c) throw new Oops('Pick a course.');
    const old = p.id ? (await q('SELECT * FROM files WHERE id=$1', [int(p.id)]))[0] : null;
    if (p.id && !old) throw new Oops('That file was already removed.', 404);
    const shared = !!p.shared;
    if (old && (old.owner_id ? old.owner_id !== user.id : !canManage(user, c.semester_id))) throw new Oops('Only the person who added this file can change it.', 403);
    if (shared) guard(user, c.semester_id);
    else if (!canManage(user, c.semester_id) && !(await takes(q, user.id, c.id))) throw new Oops('Pick one of your courses.');
    const link = url(p.url);
    if (!link) throw new Oops('Paste the Google Drive link.');
    const row = { course_id: c.id, owner_id: shared ? null : user.id, title: need(p.title, 'A name for the file', 160), url: link, note: str(p.note, 500) };
    if (old) { await update(q, 'files', old.id, row); return; }
    const f = await insert(q, 'files', { ...row, added_by: user.id });
    if (shared && p.notify) await notifyUsers(ctx, (await audience(q, c.semester_id, c.id)).map((r) => r.id), { type: 'file', title: `New file for ${c.short || c.code || c.title}`, body: row.title, link: `pages/files/${f.id}` });
  },
  async 'file.delete'({ q, user }, p) {
    const [f] = await q('SELECT f.*, c.semester_id FROM files f JOIN courses c ON c.id=f.course_id WHERE f.id=$1', [int(p.id)]);
    if (!f) return;
    if (f.owner_id ? f.owner_id !== user.id : !canManage(user, f.semester_id)) throw new Oops('Only the person who added this file can delete it.', 403);
    await q('DELETE FROM files WHERE id=$1', [f.id]);
  },

  // ---- announcements ----
  async 'announce.load'({ q, user }, p) { const sem = int(p.semester_id); guard(user, sem); return { announcements: await announcementsFor(q, sem, [], true) }; },
  async 'announce.save'(ctx, p) {
    const { q, user } = ctx;
    const old = p.id ? (await q('SELECT * FROM announcements WHERE id=$1', [int(p.id)]))[0] : null;
    if (p.id && !old) throw new Oops('That announcement was deleted.', 404);
    const sem = old ? old.semester_id : int(p.semester_id);
    guard(user, sem);
    const course = int(p.course_id);
    const [c] = course ? await q('SELECT * FROM courses WHERE id=$1 AND semester_id=$2', [course, sem]) : [null];
    if (course && !c) throw new Oops('That course is not in this semester.');
    const links = cleanLinks(p.links);
    const row = { title: need(p.title, 'A title', 120), body: str(p.body, 5000), links, course_id: c?.id ?? null, pinned: !!p.pinned };
    if (old) { await update(q, 'announcements', old.id, row); return { id: old.id }; }
    await limit(q, `notice:${user.id}`, 20, 60);
    const a = await insert(q, 'announcements', { ...row, semester_id: sem, created_by: user.id });
    const ids = (sem === null ? await q('SELECT id FROM users WHERE NOT disabled') : await audience(q, sem, row.course_id)).map((r) => r.id);
    if (p.notify !== false) await notifyUsers(ctx, ids, { type: 'notice', title: c ? `${c.short || c.code || c.title}: ${row.title}` : row.title, body: row.body.slice(0, 200) || links.map((l) => l.label || new URL(l.url).hostname).join(', '), link: `announcements/${a.id}` });
    return { id: a.id, sent: ids.length };
  },
  async 'announce.delete'({ q, user }, p) {
    const [a] = await q('SELECT * FROM announcements WHERE id=$1', [int(p.id)]);
    if (!a) return;
    guard(user, a.semester_id);
    await q('DELETE FROM announcements WHERE id=$1', [a.id]);
  },
};
