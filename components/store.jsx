'use client';
// Talks to the server and holds what the screens show.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_TEXTS } from '../shared/texts.js';
import { clock, expand, nowIn, span } from '../shared/schedule.js';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
export const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('khata.' + k)); } catch { return null; } },
  set(k, v) { try { if (v === null) localStorage.removeItem('khata.' + k); else localStorage.setItem('khata.' + k, JSON.stringify(v)); } catch {} },
};

export async function rpc(action, payload = {}, extra = {}) {
  let res;
  try {
    res = await fetch('/api/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, payload, ...extra }) });
  } catch {
    throw Object.assign(new Error('You are offline. Connect to the internet and try again.'), { offline: true });
  }
  const body = await res.json().catch(() => ({ error: 'The server did not answer properly. Try again in a moment.' }));
  if (!res.ok || body.error) throw Object.assign(new Error(body.error || 'Something went wrong.'), body, { status: res.status });
  return body;
}

export function useHash() {
  const read = () => (typeof location === 'undefined' ? [] : decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/').filter(Boolean));
  const [route, set] = useState([]);
  useEffect(() => { const f = () => set(read()); f(); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return route;
}
export const go = (path) => { location.hash = '#/' + path; };

export function Provider({ children }) {
  const [phase, setPhase] = useState('loading'); // loading | out | in | nodb | error
  const [status, setStatus] = useState(null);
  const [data, setData] = useState(null);
  const [stale, setStale] = useState(null); // time of the saved copy while offline
  const [toast, setToast] = useState(null);
  const [now, setNow] = useState(null);
  const seq = useRef(0);
  const last = useRef(0);
  const dataRef = useRef(null);
  dataRef.current = data;

  const say = useCallback((text, bad = false, undo = null) => setToast({ text, bad, undo, id: Date.now() + Math.random() }), []);
  const apply = useCallback((d) => { setData(d); setPhase('in'); setStale(null); last.current = Date.now(); store.set('boot', d); }, []);
  const signedOut = useCallback(async () => {
    store.set('boot', null);
    setData(null);
    try { setStatus((await rpc('status')).result); setPhase('out'); } catch (e) { setPhase(e.no_database ? 'nodb' : 'error'); }
  }, []);

  const refresh = useCallback(async (extra = {}) => {
    const n = ++seq.current;
    try {
      const { data: d } = await rpc('boot', {}, extra);
      if (n === seq.current) apply(d);
      return true;
    } catch (e) {
      if (e.signed_out) await signedOut();
      else if (e.no_database) setPhase('nodb');
      else if (dataRef.current) setStale(dataRef.current.at);
      else setPhase('error');
      return false;
    }
  }, [apply, signedOut]);

  /** Change something. `now` updates the screen at once; the server's answer then replaces it. */
  const act = useCallback(async (action, payload, { ok, now: optimistic, silent } = {}) => {
    const n = ++seq.current;
    const before = dataRef.current;
    if (optimistic && before) setData(optimistic(before));
    try {
      const r = await rpc(action, payload, { refresh: true });
      if (r.data && n === seq.current) apply(r.data);
      if (ok) say(ok);
      return r.result || {};
    } catch (e) {
      if (e.signed_out) { await signedOut(); return null; }
      if (optimistic && n === seq.current) setData(before);
      if (!silent) say(e.message, true);
      return silent ? { error: e.message } : null;
    }
  }, [apply, say, signedOut]);

  useEffect(() => {
    const cached = store.get('boot');
    // A copy saved by an older version of the app lacks newer parts, so it is not used.
    if (cached?.me && cached.mail && cached.parts && cached.crs) { setData(cached); setPhase('in'); }
    refresh();
    const again = () => { if (document.visibilityState === 'visible' && Date.now() - last.current > 30000) refresh(); };
    document.addEventListener('visibilitychange', again);
    addEventListener('online', again);
    const t = setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - last.current > 240000) refresh(); }, 60000);
    return () => { document.removeEventListener('visibilitychange', again); removeEventListener('online', again); clearInterval(t); };
  }, [refresh]);

  const tz = data?.app.tz || 'Asia/Dhaka';
  useEffect(() => { const f = () => setNow(nowIn(tz)); f(); const t = setInterval(f, 20000); return () => clearInterval(t); }, [tz]);

  const theme = data?.me.prefs.theme || 'board';
  useEffect(() => { if (data) { document.documentElement.dataset.theme = theme; store.set('theme', theme); } }, [theme, !data]);

  const texts = data?.texts || status?.texts;
  const appName = data?.app.name || status?.app.name || 'Khata';
  const t = useCallback((k) => (texts?.[k] ?? DEFAULT_TEXTS[k] ?? '').replaceAll('{app}', appName), [texts, appName]);
  useEffect(() => { document.title = appName; }, [appName]);

  const value = { phase, status, data, stale, toast, setToast, say, act, refresh, signedOut, t, appName, today: now?.date, time: now?.time, h24: !!data?.me.prefs.h24 };
  return <Ctx.Provider value={value}>{now ? children : null}</Ctx.Provider>;
}

/** Lookups over a set of routine data: the person's own (default) or a semester a CR manages. */
export function useWorld(src) {
  const { data, h24 } = useApp();
  const w = src || data;
  return useMemo(() => {
    const byId = (l) => new Map((l || []).map((x) => [x.id, x]));
    const tag = byId(data.tags);
    const course = byId(w.courses);
    const chapter = byId(w.chapters);
    const item = byId(w.items);
    const keyed = (l) => new Map((l || []).map((x) => [`${x.item_id}@${x.date}`, x]));
    const logs = keyed(w.logs);
    const notes = keyed(w.notes);
    const results = keyed(w.results);
    const cache = new Map();
    const input = { items: w.items, exceptions: w.exceptions, holidays: w.holidays, semesters: data.semesters };
    const occ = (from, to) => {
      const k = from + to;
      if (!cache.has(k)) cache.set(k, expand(input, from, to).map((o) => ({ ...o, tag: tag.get(o.tag_id), course: course.get(o.course_id) })));
      return cache.get(k);
    };
    const group = byId(data.groups);
    const book = byId(w.books);
    const topic = byId(w.topics);
    const part = byId(w.parts);
    const inChapter = new Map();
    for (const x of w.topics || []) { if (!inChapter.has(x.chapter_id)) inChapter.set(x.chapter_id, []); inChapter.get(x.chapter_id).push(x); }
    const crs = w.crs || [];
    const short = (c) => (c ? c.short || c.code || c.title : '');
    const name = (o, long = false) => {
      const c = o.course;
      const it = o.item || o;
      if (it.all_courses) return o.title || `${o.tag?.name || 'Exam'} for all courses`;
      if (!c) return o.title || o.tag?.name || 'Untitled';
      if (o.tag?.kind === 'class' && !o.title) return long ? c.title : short(c);
      const what = o.title || o.tag?.name || '';
      return what.toLowerCase().startsWith(short(c).toLowerCase()) ? what : `${short(c)} ${what}`;
    };
    /** The course and the rest of the name apart, so the course can be drawn on its own colour. */
    const parts = (o, long = false) => {
      const c = o.course;
      if (!c || o.item?.all_courses) return { c: null, text: name(o, long) };
      if (o.tag?.kind === 'class' && !o.title) return { c, text: long ? c.title : '' };
      const what = o.title || o.tag?.name || '';
      return { c, text: what.toLowerCase().startsWith(short(c).toLowerCase() + ' ') ? what.slice(short(c).length + 1) : what };
    };
    return {
      src: w, tag, course, chapter, item, group, book, topic, part,
      topicsIn: (id) => inChapter.get(id) || [],
      chapterName: (c) => (c ? (c.number ? `${c.number}. ${c.title}` : c.title) : ''),
      partsOf: (id) => (w.parts || []).filter((p) => p.course_id === id),
      /** Which CR made an official entry. Only useful when a semester has two or more. */
      crOf: (it) => (crs.length > 1 && !it.owner_id && !it.group_id ? crs.find((c) => c.id === it.created_by) : null),
      logs, notes, results, occ, name, parts, short,
      colour: (o) => o.course?.color || o.tag?.color || 'grey',
      clock: (x) => clock(x, h24), span: (a, b) => span(a, b, h24),
      isTask: (o) => o.tag?.kind === 'exam' || o.tag?.kind === 'deadline',
      done: (o) => !!results.get(o.key)?.done,
    };
  }, [w, data, h24]);
}
/** CR mode off: a CR or the SuperUser sees the app the way a student does. */
export const crMode = (me) => me.role !== 'student' && me.prefs.cr_mode !== false;
export const canManage = (me, sem) => crMode(me) && (me.role === 'super' || me.cr_semesters.includes(sem));

/** Everything of one semester, for the CR dashboard and for browsing courses. */
export function useManage(semId) {
  const { say } = useApp();
  const [m, set] = useState(null);
  const load = useCallback(async () => { if (!semId) return; try { set((await rpc('manage.load', { semester_id: semId })).result.manage); } catch (e) { say(e.message, true); } }, [semId, say]);
  useEffect(() => { set(null); load(); }, [load]);
  return [m, load];
}

/** Classmates, for mail and group invitations. */
export function usePeople() {
  const { say } = useApp();
  const [people, set] = useState(null);
  useEffect(() => { rpc('people.load').then((r) => set(r.result.people)).catch((e) => say(e.message, true)); }, [say]);
  return people;
}
