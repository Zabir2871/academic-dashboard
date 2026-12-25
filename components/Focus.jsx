'use client';
// Focus timer: read theory, then practise math, with the journal next to it. Survives closing the app.
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Pause, Play, Plus, SkipForward } from 'lucide-react';
import { go, store, useApp, useWorld } from './store.jsx';
import { Btn, Check2, Dialog, DoBtn, cx } from './ui.jsx';
import { Covers, SessionName } from './Study.jsx';
import { partsOf } from '../shared/planner.js';
import { duration } from '../shared/schedule.js';

const listeners = new Set();
export const focusState = () => store.get('focus');
const setFocus = (f) => { store.set('focus', f); listeners.forEach((x) => x()); };
export function useFocus() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); const t = setInterval(f, 1000); return () => { listeners.delete(f); clearInterval(t); }; }, []);
  const f = focusState();
  if (!f) return null;
  const p = f.parts[f.i];
  const ran = p.ran + (f.since ? Date.now() - f.since : 0);
  return { ...f, part: p, ran, left: p.min * 60000 - ran };
}
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
let audio;
function chime() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    [660, 880].forEach((hz, i) => { const o = audio.createOscillator(); const g = audio.createGain(); o.frequency.value = hz; g.gain.setValueAtTime(0.0001, audio.currentTime + i * 0.25); g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + i * 0.25 + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + i * 0.25 + 0.6); o.connect(g).connect(audio.destination); o.start(audio.currentTime + i * 0.25); o.stop(audio.currentTime + i * 0.25 + 0.7); });
  } catch {}
  navigator.vibrate?.([200, 100, 200]);
}
export async function systemNote(title, body, url, tag) {
  try { if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return; const reg = await navigator.serviceWorker?.getRegistration(); reg?.showNotification(title, { body, icon: '/icon-192.png', badge: '/badge.png', tag, data: { url } }); } catch {}
}
/** Banks the running time and moves on to the next part. */
function next(f) {
  const parts = f.parts.map((p, i) => (i === f.i ? { ...p, ran: p.ran + (f.since ? Date.now() - f.since : 0) } : p));
  if (f.i + 1 < parts.length) setFocus({ ...f, parts, i: f.i + 1, since: Date.now() });
  else setFocus({ ...f, parts, since: null, over: true });
}

/** Small clock in the frame while the timer runs and another screen is open. Also rings when a part ends. */
export function FocusChip() {
  const f = useFocus();
  const rung = useRef('');
  useEffect(() => {
    if (!f || !f.since || f.over || f.left > 0) return;
    const k = `${f.id}:${f.i}`;
    if (rung.current === k) return;
    rung.current = k;
    chime();
    const n = f.parts[f.i + 1];
    systemNote(n ? `Time to switch: ${n.long.toLowerCase()}` : 'Study session finished', f.title, `/#/focus/${f.id}`, 'focus');
    next(focusState());
  });
  if (!f) return null;
  return <a className="focuschip" href={`#/focus/${f.id}`}><Play size={14} aria-hidden /><span>{f.over ? 'Session finished' : `${f.part.long} ${mmss(f.left)}`}{!f.since && !f.over && ' (paused)'}</span></a>;
}

export function Focus({ id, onClose }) {
  const { data, act, t } = useApp();
  const w = useWorld();
  const f = useFocus();
  const [body, setBody] = useState(() => store.get('focus.note.' + id) ?? data.journal.find((j) => String(j.session_id) === id)?.body ?? '');
  const [end, setEnd] = useState(false);
  const lock = useRef(null);
  const live = data.sessions.find((x) => String(x.id) === id);
  const mine = f && String(f.id) === id;
  // The planner may rebuild today's list while the timer runs, so the timer keeps its own copy.
  const s = live || (mine ? f.copy : null);
  const running = mine && !!f.since;
  useEffect(() => {
    if (!running) return undefined;
    const on = async () => { try { if (document.visibilityState === 'visible') lock.current = await navigator.wakeLock?.request('screen'); } catch {} };
    on();
    document.addEventListener('visibilitychange', on);
    return () => { document.removeEventListener('visibilitychange', on); lock.current?.release?.().catch(() => {}); lock.current = null; };
  }, [running]);
  if (!s) return <Dialog title="Session not found" onClose={onClose}><p>This session was changed or removed. Pick another one from your study plan.</p><Btn onClick={() => go('study')}>Open study plan</Btn></Dialog>;
  const c = w.course.get(s.course_id);
  const parts = mine ? f.parts : partsOf(s).map((p) => ({ ...p, ran: 0 }));
  const all = parts.reduce((n, p) => n + p.min, 0) || 1;
  const begin = () => {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch {}
    const list = partsOf(s).map((p) => ({ key: p.key, long: p.long, label: p.label, min: p.min, ran: 0, done: p.done }));
    const first = Math.max(0, list.findIndex((p) => !p.done));
    act('session.save', { id: s.id, keep: true }, { silent: true }); // the planner leaves a started session alone
    setFocus({ id: s.id, title: s.title, copy: s, parts: list, i: first, since: Date.now() });
  };
  const pause = () => setFocus({ ...focusState(), since: null, parts: f.parts.map((p, i) => (i === f.i ? { ...p, ran: f.ran } : p)) });
  const note = (v) => { setBody(v); store.set('focus.note.' + id, v); };
  const other = f && !mine;
  return (
    <section className={cx('focus', c && 'c-' + c.color)} aria-label="Focus timer">
      <header><Btn icon={ChevronDown} tip="Hide the timer. It keeps running." onClick={onClose} /><span><SessionName s={s} w={w} /></span></header>
      <div className="focus-in">
        <div className="focus-main">
          <p className="focus-now">{!mine ? 'Ready when you are' : f.over ? 'All parts are done' : f.part.long}</p>
          <p className="focus-time" role="timer" aria-live="off">{mine ? (f.over ? '00:00' : mmss(f.left)) : mmss(parts[0].min * 60000)}</p>
          <div className="focus-bar" aria-hidden>{parts.map((p, i) => <span key={p.key} className={p.key} style={{ flex: p.min / all }}><i style={{ width: `${Math.min(100, ((mine && i === f.i && !f.over ? f.ran : p.ran) / (p.min * 60000)) * 100)}%` }} /></span>)}</div>
          <ol className="focus-parts">{parts.map((p, i) => <li key={p.key} className={cx(mine && i === f.i && !f.over && 'on', (p.done || (mine && (i < f.i || f.over))) && 'past')}><b>{p.long}</b> <span>{duration(p.min)}</span></li>)}</ol>
          <div className="focus-act">
            {!mine && <Btn kind="primary big" icon={Play} disabled={other} onClick={begin}>Start</Btn>}
            {other && <p>Another session is running. <a href={`#/focus/${f.id}`}>Open it</a></p>}
            {mine && !f.over && <Btn kind="primary big" icon={running ? Pause : Play} onClick={() => (running ? pause() : setFocus({ ...focusState(), since: Date.now() }))}>{running ? 'Pause' : 'Go on'}</Btn>}
            {mine && !f.over && f.i + 1 < f.parts.length && <Btn kind="big" icon={SkipForward} onClick={() => next(focusState())}>{`Go to ${f.parts[f.i + 1].label.toLowerCase()}`}</Btn>}
            {mine && !f.over && <Btn kind="big" icon={Plus} onClick={() => setFocus({ ...focusState(), parts: f.parts.map((p, i) => (i === f.i ? { ...p, min: p.min + 5 } : p)) })}>5 min</Btn>}
            {mine && <Btn kind={f.over ? 'primary big' : 'big'} onClick={() => { if (running) pause(); setEnd(true); }}>Finish</Btn>}
          </div>
          {!!s.topics?.length && <div className="focus-topics"><b>To cover</b><Covers s={s} w={w} /></div>}
        </div>
        <label className="focus-note"><span>{t('form.journal.body.label')}</span><textarea value={body} onChange={(e) => note(e.target.value)} placeholder={t('form.journal.body.hint')} /></label>
      </div>
      {end && mine && <Finish s={s} f={f} body={body} onClose={() => setEnd(false)} onDone={() => { setFocus(null); store.set('focus.note.' + id, null); setEnd(false); onClose(); }} act={act} />}
    </section>
  );
}
function Finish({ s, f, body, onClose, onDone, act }) {
  const { data } = useApp();
  const [done, set] = useState(() => Object.fromEntries(f.parts.map((p, i) => [p.key, p.done || f.over || i < f.i || p.ran >= p.min * 60000 * 0.9])));
  const [chs, setChs] = useState([]);
  const [tps, setTps] = useState([]);
  const topics = (s.topics || []).filter((x) => !x.topic_id && x.id && (data.progress[x.id] || 0) < 100);
  const small = (s.topics || []).filter((x) => x.topic_id && !data.done_topics.includes(x.topic_id));
  const spent = Math.round(f.parts.reduce((n, p) => n + p.ran, 0) / 60000);
  return (
    <Dialog title="How did it go?" onClose={onClose} foot={<><DoBtn kind="quiet" run={async () => { onDone(); }}>Discard timer</DoBtn><Btn onClick={onClose}>Go on studying</Btn><DoBtn kind="primary" run={async () => { if (await act('session.finish', { id: s.id, read_done: !!done.read, math_done: !!done.math, spent, body, chapters: chs, topics: tps }, { ok: spent ? `${duration(spent)} added to your journal` : 'Saved' })) onDone(); }}>Save</DoBtn></>}>
      <p>You studied for {duration(spent)}.</p>
      <div className="ticks">{f.parts.map((p) => <Check2 key={p.key} checked={done[p.key]} onChange={(on) => set({ ...done, [p.key]: on })}>{p.long} is finished</Check2>)}</div>
      {!!small.length && <><h3>Topics you have finished</h3><div className="ticks">{small.map((x) => <Check2 key={x.topic_id} checked={tps.includes(x.topic_id)} onChange={(on) => setTps(on ? [...tps, x.topic_id] : tps.filter((y) => y !== x.topic_id))}>{x.title} <small className="muted">{x.chapter}</small></Check2>)}</div>{!topics.length && <p className="muted small">The plan moves on to the next topics.</p>}</>}
      {!!topics.length && <><h3>Chapters you have finished completely</h3><div className="ticks">{topics.map((x) => <Check2 key={x.id} checked={chs.includes(x.id)} onChange={(on) => setChs(on ? [...chs, x.id] : chs.filter((y) => y !== x.id))}>{x.title}</Check2>)}</div><p className="muted small">The plan moves on to the next chapters.</p></>}
      {!body && <p className="muted small">You can still write in your journal later, under Study plan.</p>}
    </Dialog>
  );
}
