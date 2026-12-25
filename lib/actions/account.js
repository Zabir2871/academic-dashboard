import { insert, update, getSettings } from '../db.js';
import { nowIn } from '../../shared/schedule.js';
import { DEFAULT_STUDY } from '../../shared/planner.js';
import { ensureVapid, push, validEndpoint } from '../notify.js';
import { Oops, checkPassword, classKey, hashPassword, int, ints, limit, need, newPassword, sameSecret, sha, str, token } from '../util.js';

export const DAYS_SIGNED_IN = 60;

/** Two tags to begin a personal routine with. Everyone can rename, delete or add their own. */
export async function newUser(q, row) {
  const user = await insert(q, 'users', row);
  await q("INSERT INTO tags (owner_id,name,color,kind,sort) VALUES ($1,'Personal','teal','other',0),($1,'Group study','purple','other',1)", [user.id]);
  return user;
}

async function startSession(ctx, user) {
  const t = token();
  await ctx.q('DELETE FROM sessions WHERE expires_at<now()');
  await ctx.q(`INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '${DAYS_SIGNED_IN} days')`, [sha(t), user.id]);
  ctx.setCookie(t);
}

// ---- before signing in ----
export const open = {
  async status({ q }) {
    const s = await getSettings(q);
    const [{ n }] = await q("SELECT count(*)::int AS n FROM users WHERE role='super'");
    const texts = await q("SELECT key,value FROM ui_texts WHERE key LIKE 'auth.%' OR key LIKE 'install.%'");
    return { app: { name: s.app_name, signup_open: s.signup_open, needs_code: !!s.join_code }, texts: Object.fromEntries(texts.map((t) => [t.key, t.value])), needs_setup: n === 0, has_key: !!process.env.SETUP_KEY, local: !process.env.VERCEL };
  },
  async signup(ctx, p) {
    const { q } = ctx;
    const s = await getSettings(q);
    if (!s.signup_open) throw new Oops('New accounts are closed right now. Ask the SuperUser to open them.');
    await limit(q, `signup:${ctx.ip}`, 60, 60); // a whole class may share one campus Wi-Fi address
    if (s.join_code && !sameSecret(str(p.join_code, 100).toLowerCase(), String(s.join_code).trim().toLowerCase())) throw new Oops('That join code is not right. Ask your CR for the current one.');
    const row = {
      name: need(p.name, 'Your name', 80), nickname: need(p.nickname, 'A nickname', 30), class_id: need(p.class_id, 'Your class ID', 40), class_key: classKey(p.class_id),
      password_hash: await hashPassword(newPassword(p.password)), study: DEFAULT_STUDY, cal_token: token(24),
    };
    const [taken] = await q('SELECT 1 AS x FROM users WHERE class_key=$1', [row.class_key]);
    if (taken) throw new Oops('An account with this class ID already exists. Sign in instead, or ask the SuperUser if it is not yours.');
    const user = await newUser(q, row);
    await startSession(ctx, user);
    return { ok: true };
  },
  async login(ctx, p) {
    const { q } = ctx;
    const key = classKey(p.class_id);
    await limit(q, `login:${key}`, 10, 15);
    await limit(q, `loginip:${ctx.ip}`, 200, 15);
    const [u] = await q('SELECT * FROM users WHERE class_key=$1', [key]);
    if (!(await checkPassword(String(p.password ?? ''), u?.password_hash)) || !u) throw new Oops('Class ID or password is not right.', 401);
    if (u.disabled) throw new Oops('This account is switched off. Ask the SuperUser.', 403);
    await q('DELETE FROM attempts WHERE key=$1', [`login:${key}`]);
    await startSession(ctx, u);
    return { ok: true };
  },
  // First run: make the SuperUser. Later: the same key resets a forgotten SuperUser password.
  async setup(ctx, p) {
    const { q } = ctx;
    await limit(q, `setup:${ctx.ip}`, 10, 60);
    if (process.env.SETUP_KEY) {
      if (!sameSecret(str(p.setup_key, 200), process.env.SETUP_KEY.trim())) throw new Oops('That setup key does not match the SETUP_KEY you set on Vercel.');
    } else if (process.env.VERCEL) throw new Oops('Add a SETUP_KEY in your Vercel project settings, redeploy, then come back here.');
    const password_hash = await hashPassword(newPassword(p.password));
    const user = await ctx.db.tx(async (tq) => {
      await tq('SELECT pg_advisory_xact_lock(724534)');
      const supers = await tq("SELECT * FROM users WHERE role='super'");
      if (!supers.length) {
        return newUser(tq, { name: need(p.name, 'Your name', 80), nickname: need(p.nickname, 'A nickname', 30), class_id: need(p.class_id, 'Your class ID', 40), class_key: classKey(p.class_id), password_hash, role: 'super', study: DEFAULT_STUDY, cal_token: token(24) });
      }
      if (!process.env.SETUP_KEY) throw new Oops('The SuperUser already exists. Sign in instead.');
      const u = supers.find((x) => x.class_key === classKey(p.class_id));
      if (!u) throw new Oops('No SuperUser has that class ID.');
      await tq('DELETE FROM sessions WHERE user_id=$1', [u.id]);
      return update(tq, 'users', u.id, { password_hash, disabled: false });
    });
    await startSession(ctx, user);
    return { ok: true };
  },
  async logout(ctx) {
    if (ctx.tokenHash) await ctx.q('DELETE FROM sessions WHERE token_hash=$1', [ctx.tokenHash]);
    ctx.setCookie(null);
    return { ok: true };
  },
};

// ---- signed in ----
export const mine = {
  async 'profile.save'({ q, user }, p) {
    const row = {};
    if ('name' in p) row.name = need(p.name, 'Your name', 80);
    if ('nickname' in p) row.nickname = need(p.nickname, 'A nickname', 30);
    if (p.prefs && typeof p.prefs === 'object') {
      const prefs = { ...user.prefs };
      for (const k of ['theme', 'h24', 'welcomed', 'morning', 'evening', 'compact', 'cr_mode', 'types_asked', 'past_credit', 'past_gpa']) if (k in p.prefs) prefs[k] = typeof p.prefs[k] === 'boolean' ? p.prefs[k] : str(p.prefs[k], 30);
      row.prefs = prefs;
    }
    if (Object.keys(row).length) await update(q, 'users', user.id, row);
  },
  async 'password.change'(ctx, p) {
    const { q, user } = ctx;
    await limit(q, `pw:${user.id}`, 10, 15);
    if (!(await checkPassword(String(p.current ?? ''), user.password_hash))) throw new Oops('Your current password is not right.');
    await update(q, 'users', user.id, { password_hash: await hashPassword(newPassword(p.password)) });
    await q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [user.id, ctx.tokenHash]);
  },
  async 'enroll.options'({ q }, p) {
    const id = int(p.semester_id);
    return { courses: await q('SELECT id,semester_id,kind,track_id,code,short,title,credit,instructor,color FROM courses WHERE semester_id=$1 ORDER BY sort,id', [id]) };
  },
  async 'enroll.save'({ db, q, user }, p) {
    const [sem] = await q('SELECT * FROM semesters WHERE id=$1', [int(p.semester_id)]);
    if (!sem) throw new Oops('Pick your semester.');
    if (!sem.is_open && user.role !== 'super' && user.semester_id !== sem.id) throw new Oops(`${sem.title} is not open yet.`);
    const courses = await q('SELECT * FROM courses WHERE semester_id=$1', [sem.id]);
    const major = int(p.major_track_id);
    const minor = int(p.minor_track_id);
    const majors = ints(p.major_ids);
    const minors = ints(p.minor_ids);
    const check = (ids, kind, track, count, word) => {
      const offered = courses.filter((c) => (c.kind === kind || c.kind === 'either') && c.track_id === track);
      for (const id of ids) if (!offered.some((c) => c.id === id)) throw new Oops(`One of those ${word} courses is not offered this semester.`);
      const max = Math.min(count, offered.length);
      if (ids.length !== max) throw new Oops(`Pick ${max} ${word} ${max === 1 ? 'course' : 'courses'}.`);
    };
    if (sem.major_count) { if (!major) throw new Oops('Pick your major.'); check(majors, 'major', major, sem.major_count, 'major'); }
    if (sem.minor_count) {
      if (!minor) throw new Oops('Pick your minor.');
      if (minor === major) throw new Oops('Your minor has to be different from your major.');
      check(minors, 'minor', minor, sem.minor_count, 'minor');
    }
    await db.tx(async (tq) => {
      await tq('DELETE FROM enrollments WHERE user_id=$1 AND semester_id=$2', [user.id, sem.id]);
      for (const id of sem.major_count ? majors : []) await insert(tq, 'enrollments', { user_id: user.id, semester_id: sem.id, course_id: id, role: 'major' });
      for (const id of sem.minor_count ? minors : []) await insert(tq, 'enrollments', { user_id: user.id, semester_id: sem.id, course_id: id, role: 'minor' });
      await tq('INSERT INTO user_semesters (user_id,semester_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [user.id, sem.id]);
      const row = { semester_id: sem.id, plan_sig: null };
      if (sem.major_count) row.major_track_id = major;
      if (sem.minor_count) row.minor_track_id = minor;
      await update(tq, 'users', user.id, row);
    });
  },
  async 'notif.read'({ q, user }, p) {
    if (p.all) await q('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL', [user.id]);
    else await q('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND id=ANY($2::int[]) AND read_at IS NULL', [user.id, ints(p.ids)]);
  },
  async 'push.key'({ q }) { return { key: (await ensureVapid(q)).publicKey }; },
  async 'push.on'({ q, user }, p) {
    const s = p.sub || {};
    if (!validEndpoint(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) throw new Oops('This browser gave a notification address we cannot use.');
    await q('INSERT INTO push_subs (user_id,endpoint,keys) VALUES ($1,$2,$3) ON CONFLICT (endpoint) DO UPDATE SET user_id=EXCLUDED.user_id, keys=EXCLUDED.keys', [user.id, str(s.endpoint, 1000), JSON.stringify({ p256dh: str(s.keys.p256dh, 200), auth: str(s.keys.auth, 100) })]);
    await q('DELETE FROM push_subs WHERE user_id=$1 AND id NOT IN (SELECT id FROM push_subs WHERE user_id=$1 ORDER BY id DESC LIMIT 8)', [user.id]);
  },
  async 'push.off'({ q, user }, p) { await q('DELETE FROM push_subs WHERE user_id=$1 AND endpoint=$2', [user.id, str(p.endpoint, 1000)]); },
  async 'push.test'({ q, user }) {
    await limit(q, `ptest:${user.id}`, 5, 10);
    const n = await push(q, [{ user_id: user.id, title: 'Reminders are on', body: 'Class changes, exams and deadlines will show up here.', url: '/' }]);
    if (!n) throw new Oops('The test did not reach your phone. Turn reminders off and on again.');
  },
  async 'cal.reset'({ q, user }) { await update(q, 'users', user.id, { cal_token: token(24) }); },
  async 'account.delete'(ctx, p) {
    if (ctx.user.role === 'super') throw new Oops('The SuperUser account cannot delete itself.');
    if (!(await checkPassword(String(p.password ?? ''), ctx.user.password_hash))) throw new Oops('Your password is not right.');
    await ctx.q('DELETE FROM users WHERE id=$1', [ctx.user.id]);
    ctx.setCookie(null);
    return { gone: true };
  },
};
export { nowIn };
