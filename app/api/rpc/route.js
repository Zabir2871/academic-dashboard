// The single door into the server: POST { action, payload }.
import { after } from 'next/server';
import { cookies } from 'next/headers';
import { NoDatabase, getDb } from '../../../lib/db.js';
import { boot } from '../../../lib/data.js';
import { Oops, sha } from '../../../lib/util.js';
import { DAYS_SIGNED_IN, mine, open } from '../../../lib/actions/account.js';
import { student } from '../../../lib/actions/student.js';
import { routine } from '../../../lib/actions/routine.js';
import { social } from '../../../lib/actions/social.js';
import { superuser } from '../../../lib/actions/super.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const signedIn = { ...mine, ...student, ...routine, ...social };
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req) {
  try {
    const origin = req.headers.get('origin');
    if (origin && new URL(origin).host !== (req.headers.get('x-forwarded-host') || req.headers.get('host'))) return json({ error: 'That request came from another site.' }, 403);
    if (!(req.headers.get('content-type') || '').includes('application/json')) return json({ error: 'Bad request.' }, 415);
    const { action, payload = {}, refresh, force } = await req.json();
    const db = await getDb();
    const jar = await cookies();
    const raw = jar.get('khata_s')?.value;
    const https = (req.headers.get('x-forwarded-proto') || new URL(req.url).protocol).startsWith('https');
    const ctx = {
      db, q: db.q, user: null, tokenHash: raw ? sha(raw) : null, later: (fn) => after(async () => { try { await fn(); } catch (e) { console.error('later', e.message); } }),
      ip: (req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim(),
      setCookie: (t) => jar.set('khata_s', t || '', { httpOnly: true, sameSite: 'lax', secure: https, path: '/', maxAge: t ? DAYS_SIGNED_IN * 86400 : 0 }),
    };
    if (has(open, action)) return json({ result: (await open[action](ctx, payload || {})) || {} });

    if (ctx.tokenHash) [ctx.user] = await db.q('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND NOT u.disabled', [ctx.tokenHash]);
    if (!ctx.user) return json({ error: 'Sign in to continue.', signed_out: true }, 401);
    let result = {};
    if (action !== 'boot') {
      const isSuper = has(superuser, action);
      if (!isSuper && !has(signedIn, action)) return json({ error: 'The app is out of date. Close it and open it again.' }, 404);
      if (isSuper && ctx.user.role !== 'super') return json({ error: 'Only the SuperUser can do this.' }, 403);
      result = (await (isSuper ? superuser : signedIn)[action](ctx, payload || {})) || {};
    } else {
      ctx.later(() => db.q("UPDATE users SET last_seen=now() WHERE id=$1 AND (last_seen IS NULL OR last_seen<now()-interval '10 minutes')", [ctx.user.id]));
    }
    if (action === 'boot' || (refresh && !result.gone && !result.signed_out)) {
      const [fresh] = await db.q('SELECT * FROM users WHERE id=$1', [ctx.user.id]);
      return json({ result, data: await boot(db, fresh, { force }) });
    }
    return json({ result });
  } catch (e) {
    if (e instanceof Oops) return json({ error: e.message }, e.status);
    if (e instanceof NoDatabase) return json({ error: 'No database is connected yet.', no_database: true }, 503);
    if (e instanceof SyntaxError) return json({ error: 'Bad request.' }, 400);
    console.error(e);
    return json({ error: 'Something went wrong on the server. Try again in a moment.' }, 500);
  }
}
