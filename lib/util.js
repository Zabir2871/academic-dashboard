import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

export class Oops extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const scryptAsync = promisify(scrypt);
export const token = (n = 32) => randomBytes(n).toString('base64url');
export const sha = (s) => createHash('sha256').update(s).digest('hex');
export async function hashPassword(pw) {
  const salt = randomBytes(16).toString('base64url');
  return `s1$${salt}$${(await scryptAsync(pw, salt, 64)).toString('base64url')}`;
}
export async function checkPassword(pw, stored) {
  const [, salt, h] = (stored || 's1$x$x').split('$');
  const a = await scryptAsync(pw, salt, 64);
  const b = Buffer.from(h, 'base64url');
  return a.length === b.length && timingSafeEqual(a, b);
}
export function sameSecret(a, b) {
  return timingSafeEqual(Buffer.from(sha(String(a))), Buffer.from(sha(String(b))));
}

// ---- input checks ----
export const str = (v, max = 200) => String(v ?? '').replace(/\u0000/g, '').trim().slice(0, max);
export function need(v, label, max = 200) {
  const s = str(v, max);
  if (!s) throw new Oops(`${label} is needed.`);
  return s;
}
export const int = (v) => { const n = Number(v); return v === null || v === '' || v === undefined || !Number.isInteger(n) || Math.abs(n) > 2147483647 ? null : n; };
export const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
export const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v ? v : null);
export const time = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : null);
export const oneOf = (v, list, d) => (list.includes(v) ? v : d);
export const COLORS = ['green', 'teal', 'blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'brown', 'grey'];
export const color = (v) => oneOf(v, COLORS, 'grey');
export function url(v) {
  const s = str(v, 1000);
  if (!s) return '';
  const full = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s;
  try { const u = new URL(full); if (u.protocol === 'https:' || u.protocol === 'http:') return u.href; } catch {}
  throw new Oops('That link does not look right. It should start with https://');
}
export const ints = (v, max = 100) => (Array.isArray(v) ? [...new Set(v.map(int).filter((x) => x !== null))].slice(0, max) : []);
export function newPassword(v) {
  const s = String(v ?? '');
  if (s.length < 6) throw new Oops('Use a password with at least 6 characters.');
  if (s.length > 200) throw new Oops('That password is too long.');
  return s;
}
export const classKey = (v) => str(v, 40).toUpperCase().replace(/\s+/g, '');

export async function limit(q, key, max, minutes) {
  const [r] = await q(
    `INSERT INTO attempts (key,n,reset_at) VALUES ($1,1,now()+make_interval(mins=>$2::int))
     ON CONFLICT (key) DO UPDATE SET n=CASE WHEN attempts.reset_at<now() THEN 1 ELSE attempts.n+1 END,
       reset_at=CASE WHEN attempts.reset_at<now() THEN now()+make_interval(mins=>$2::int) ELSE attempts.reset_at END RETURNING n`, [key, minutes]);
  if (r.n > max) throw new Oops(`Too many tries. Wait ${minutes} minutes and try again.`, 429);
}
