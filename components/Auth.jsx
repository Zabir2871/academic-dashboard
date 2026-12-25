'use client';
// Install prompt, sign in, sign up, first-time setup, and choosing a semester.
import { useEffect, useMemo, useState } from 'react';
import { Download, Share, SquarePlus, EllipsisVertical } from 'lucide-react';
import { rpc, store, useApp } from './store.jsx';
import { Btn, Course, DoBtn, Empty, Field, Input, Select, cx } from './ui.jsx';
import { RulesDialog } from './Study.jsx';
import { DEFAULT_STUDY } from '../shared/planner.js';

// ---- installing ----
let deferred = null;
const listeners = new Set();
if (typeof window !== 'undefined') {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; listeners.forEach((f) => f()); });
  addEventListener('appinstalled', () => { deferred = null; store.set('installed', true); listeners.forEach((f) => f()); });
}
export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); return () => listeners.delete(f); }, []);
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const standalone = typeof window !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true);
  return { ios, android, standalone, ready: !!deferred, inApp: /FBAN|FBAV|Instagram|Messenger/.test(ua), async install() { if (!deferred) return false; deferred.prompt(); const { outcome } = await deferred.userChoice; deferred = null; tick((n) => n + 1); return outcome === 'accepted'; } };
}
export function InstallSteps({ i }) {
  if (i.inApp) return <ol className="howto"><li>You are inside another app's browser, which cannot install apps.</li><li>Open its menu <EllipsisVertical size={16} aria-label="menu" /> and choose <b>Open in {i.ios ? 'Safari' : 'Chrome'}</b>.</li></ol>;
  if (i.ios) return <ol className="howto"><li>Tap <Share size={16} aria-hidden /> <b>Share</b> in Safari.</li><li>Scroll down and tap <SquarePlus size={16} aria-hidden /> <b>Add to Home Screen</b>.</li><li>Open the app from your Home Screen.</li></ol>;
  return <ol className="howto"><li>Open the browser menu <EllipsisVertical size={16} aria-label="menu" />.</li><li>Tap <b>{i.android ? 'Add to Home screen' : 'Install'}</b>{i.android && <>, then <b>Install</b></>}.</li></ol>;
}
export function InstallGate({ onDone }) {
  const { t } = useApp();
  const i = useInstall();
  const [steps, setSteps] = useState(false);
  return (
    <div className="gate">
      <Mark />
      <h1>{t('install.title')}</h1>
      <p>{t('install.body')}</p>
      {i.ios || steps || i.inApp ? <InstallSteps i={i} /> : null}
      <div className="gate-actions">
        {!i.ios && !i.inApp && <Btn kind="primary big" icon={Download} onClick={async () => { if (!i.ready) setSteps(true); else if (await i.install()) onDone(); }}>{t('install.button')}</Btn>}
        <Btn kind="big" onClick={onDone}>{t('install.later')}</Btn>
      </div>
    </div>
  );
}
export const Mark = () => { const d = new Date(); return <span className="markleaf" aria-hidden><i /><b>{d.getDate()}</b></span>; };

// ---- accounts ----
export function Auth() {
  const { status, t, refresh, appName } = useApp();
  const [mode, setMode] = useState(status.needs_setup ? 'setup' : 'in');
  const [v, set] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (x) => { setError(''); set({ ...v, [k]: x }); };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await rpc({ in: 'login', up: 'signup', setup: 'setup', reset: 'setup' }[mode], v); location.hash = ''; await refresh(); } catch (x) { setError(x.message); setBusy(false); }
  };
  const F = (k, p = {}) => <Field k={`form.auth.${k}`} wide><Input value={v[k]} onChange={up(k)} required {...p} /></Field>;
  const name = F('name', { autoComplete: 'name', maxLength: 80 });
  const nick = F('nickname', { autoComplete: 'nickname', maxLength: 30 });
  const cid = F('class_id', { autoComplete: 'username', autoCapitalize: 'characters', spellCheck: false, maxLength: 40 });
  const pass = (n) => F('password', { type: 'password', autoComplete: n ? 'new-password' : 'current-password' });
  const key = (status.has_key || !status.local) && F('setup_key', { type: 'password', autoComplete: 'off' });
  return (
    <div className="gate auth">
      <Mark />
      <h1>{{ in: appName, up: t('auth.signup'), setup: 'Create the SuperUser', reset: 'Reset the SuperUser password' }[mode]}</h1>
      <p>{{ in: t('auth.tagline'), up: 'Next, you choose your semester and courses.', setup: 'This first account controls everything: semesters, courses, CRs, tags and texts. You only do this once.', reset: 'Use the setup key from Vercel to set a new password.' }[mode]}</p>
      <form onSubmit={submit} className="form">
        {mode === 'setup' && key}{(mode === 'up' || mode === 'setup') && <>{name}{nick}</>}{mode === 'reset' && key}{cid}{pass(mode !== 'in')}
        {mode === 'up' && status.app.needs_code && F('join_code', { autoComplete: 'off' })}
        {error && <p className="error wide" role="alert">{error}</p>}
        <Btn type="submit" kind="primary big" className="wide" busy={busy}>{{ in: t('auth.signin'), up: 'Create account', setup: 'Create SuperUser', reset: 'Set new password' }[mode]}</Btn>
      </form>
      {mode === 'in' && <div className="gate-links">{status.app.signup_open ? <button type="button" className="linkish" onClick={() => { setError(''); setMode('up'); }}>New here? Create an account</button> : <span className="muted">New accounts are closed right now.</span>}<details><summary>Forgot your password?</summary><p>Ask the SuperUser to set a new one for you. If you are the SuperUser, <button type="button" className="linkish" onClick={() => { setError(''); setMode('reset'); }}>use your setup key</button>.</p></details></div>}
      {(mode === 'up' || mode === 'reset') && <div className="gate-links"><button type="button" className="linkish" onClick={() => { setError(''); setMode('in'); }}>I already have an account</button></div>}
    </div>
  );
}

// ---- semester, major and minor ----
export function Enroll({ onDone, first }) {
  const { data, act, t, say } = useApp();
  const me = data.me;
  const [sem, setSem] = useState(data.semesters.find((s) => s.id === me.semester_id) || null);
  const [courses, setCourses] = useState(null);
  const [major, setMajor] = useState(me.major_track_id);
  const [minor, setMinor] = useState(me.minor_track_id);
  const [picked, setPicked] = useState({ major: data.courses.filter((c) => c.my_role === 'major').map((c) => c.id), minor: data.courses.filter((c) => c.my_role === 'minor').map((c) => c.id) });
  const [plan, setPlan] = useState(false);
  useEffect(() => {
    if (!sem) return;
    let live = true;
    setCourses(null);
    rpc('enroll.options', { semester_id: sem.id }).then((r) => live && setCourses(r.result.courses)).catch((e) => say(e.message, true));
    return () => { live = false; };
  }, [sem, say]);
  const offered = (kind, track) => (courses || []).filter((c) => (c.kind === kind || c.kind === 'either') && c.track_id === track);
  const chosen = useMemo(() => {
    const f = (kind, track, max) => { const o = offered(kind, track).map((c) => c.id); return o.length <= max ? o : picked[kind].filter((id) => o.includes(id)).slice(0, max); };
    return sem ? { major: sem.major_count ? f('major', major, sem.major_count) : [], minor: sem.minor_count ? f('minor', minor, sem.minor_count) : [] } : { major: [], minor: [] };
  }, [courses, sem, major, minor, picked]);
  const split = sem && (sem.major_count > 0 || sem.minor_count > 0);
  const need = (kind, track, n) => Math.min(n, offered(kind, track).length);
  const ok = sem && courses && (!sem.major_count || (major && chosen.major.length === need('major', major, sem.major_count))) && (!sem.minor_count || (minor && minor !== major && chosen.minor.length === need('minor', minor, sem.minor_count)));
  const toggle = (kind, id, max) => setPicked((p) => { const now = chosen[kind]; return { ...p, [kind]: now.includes(id) ? now.filter((x) => x !== id) : max === 1 ? [id] : [...now, id].slice(-max) }; });
  const save = async () => {
    const r = await act('enroll.save', { semester_id: sem.id, major_track_id: major, minor_track_id: minor, major_ids: chosen.major, minor_ids: chosen.minor });
    if (!r) return;
    if (first) setPlan(true); else onDone();
  };
  const core = (courses || []).filter((c) => c.kind === 'core');
  const part = (kind, track, setTrack, count, other, word) => {
    const list = offered(kind, track);
    const max = Math.min(count, list.length);
    return (
      <section className="pick">
        <Field label={`Your ${word}`} wide><Select value={track} onChange={setTrack} empty={`Choose your ${word}`} options={data.tracks.filter((x) => x.id !== other).map((x) => [x.id, x.name])} /></Field>
        {track && !list.length && <p className="muted small">No {word} courses are added for this subject yet. You can choose them later in Settings.</p>}
        {!!list.length && <><p className="muted small">{list.length > count ? `Pick ${count} of ${list.length}. ${chosen[kind].length} chosen.` : 'Added for you.'}</p><div className="pickcards">{list.map((c) => <button type="button" key={c.id} className={cx('pickcard', 'c-' + c.color)} aria-pressed={chosen[kind].includes(c.id)} disabled={list.length <= count} onClick={() => toggle(kind, c.id, max)}><small>{c.code}</small><b>{c.title}</b></button>)}</div></>}
      </section>
    );
  };
  return (
    <div className={cx('enroll', first && 'gate')}>
      {first && <><h1>{me.nickname}, {t('enroll.title').charAt(0).toLowerCase() + t('enroll.title').slice(1)}</h1></>}
      <div className="sems" role="group" aria-label="Semester">{data.semesters.map((s) => <button type="button" key={s.id} aria-pressed={s.id === sem?.id} disabled={!s.is_open && s.id !== me.semester_id && me.role !== 'super'} data-tip={s.is_open ? undefined : 'Not open yet'} onClick={() => setSem(s)}><b>{s.number}</b><span>{s.title}</span></button>)}</div>
      {sem && !courses && <p className="muted">Loading courses</p>}
      {sem && courses && <>
        <section className="pick"><h2>Core courses</h2><p className="muted small">{t('enroll.core')}</p>{core.length ? <ul className="corelist">{core.map((c) => <li key={c.id} className={'c-' + c.color}><Course c={c} /> {c.title}</li>)}</ul> : <Empty>No core courses are in this semester yet. You can still join, and they will appear when the SuperUser adds them.</Empty>}</section>
        {split && <div className="two">{!!sem.major_count && part('major', major, setMajor, sem.major_count, minor, 'major')}{!!sem.minor_count && part('minor', minor, setMinor, sem.minor_count, major, 'minor')}</div>}
        <div className="gate-actions"><DoBtn kind="primary big" disabled={!ok} run={save}>{first ? 'See my routine' : 'Save my semester'}</DoBtn></div>
      </>}
      {plan && <RulesDialog first study={me.study || DEFAULT_STUDY} onClose={onDone} />}
    </div>
  );
}
