'use client';
// Study plan: sessions with reading and math parts, missed time, the rules window with a live preview, and the journal.
import { useDeferredValue, useMemo, useState } from 'react';
import { Bell, BellOff, Pencil, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { go, useApp, useWorld } from './store.jsx';
import { Builder, planInput } from './Plan.jsx';
import { Area, Btn, Check2, Course, DayPick, Dialog, DoBtn, Empty, EventName, Field, Input, NoteEditor, Num, Page, Section, Seg, Select, Switch, Tabs, Times, Weight, cx, useAsk } from './ui.jsx';
import { DEFAULT_STUDY, EASY_RULES, PRESETS, RULE_TYPES, STUDY_TYPES, applyPreset, buildPlan, isMissed, lengthOf, missedMinutes, partsOf, planActive, ruleOf } from '../shared/planner.js';
import { DAYS_SHORT, addDays, duration, niceDate, relativeDay, startOfWeek, toMin, weekdayOf } from '../shared/schedule.js';

// ---- one session ----
export function PartTicks({ s }) {
  const { act } = useApp();
  const save = (p) => act('session.save', { id: s.id, ...p }, { now: (d) => ({ ...d, sessions: d.sessions.map((x) => { if (x.id !== s.id) return x; const n = { ...x, read_done: x.read_done || x.done, math_done: x.math_done || x.done, ...p, done: false }; return { ...n, done: partsOf(n).every((y) => y.done) }; }) }) });
  return <span className="parts">{partsOf(s).map((p) => <button type="button" key={p.key} role="switch" aria-checked={p.done} className={'part ' + p.key} data-tip={p.done ? `${p.long}: finished` : `Tick when finished: ${p.long.toLowerCase()}`} onClick={() => save({ [p.key + '_done']: !p.done })}><i aria-hidden />{p.label} <span>{duration(p.min)}</span></button>)}</span>;
}
/** The name of a session without the course in front, because the course is drawn as a coloured label. */
export function SessionName({ s, w }) {
  const c = w.course.get(s.course_id);
  if (!c) return s.title;
  const n = w.short(c);
  let x = s.title.replace(/^Catch up: /, '');
  for (const p of [`Read ${n}: `, `Practise ${n}: `, `${n}: `]) if (x.startsWith(p)) x = x.slice(p.length);
  if (x === `Read ${n}` || x === `Practise ${n}`) x = x.split(' ')[0] === 'Read' ? 'Reading' : 'Practice';
  return <><Course c={c} /> {x[0].toUpperCase() + x.slice(1)}</>;
}
/** What to study in a session: its chapters, with topics to tick off. */
export function Covers({ s, w }) {
  const { data, act } = useApp();
  if (!s.topics?.length || s.kind === 'assignment') return null;
  const done = new Set(data.done_topics);
  const by = new Map();
  for (const x of s.topics) { const k = x.id || x.title; if (!by.has(k)) by.set(k, { ch: w.chapter.get(x.id), title: x.chapter || x.title, id: x.id, course_id: x.course_id, topics: [] }); if (x.topic_id) by.get(k).topics.push(x); }
  const course = new Set(s.topics.map((x) => x.course_id)).size > 1;
  const tick = (id, on) => act('topic.done', { id, done: on }, { now: (d) => ({ ...d, done_topics: on ? [...d.done_topics, id] : d.done_topics.filter((z) => z !== id) }) });
  return (
    <ul className="covers">{[...by.values()].map((g, i) => {
      const book = g.ch && w.book.get(g.ch.book_id);
      const where = [book && w.src.books.filter((b) => b.course_id === g.ch.course_id).length > 1 && book.title, g.ch?.pages && `pages ${g.ch.pages}`].filter(Boolean).join(', ');
      const single = by.size === 1 && g.topics.length > 0; // the row above already names the chapter
      return <li key={i}>{single ? (g.ch?.number || where) && <small className="muted">{[g.ch?.number && `Chapter ${g.ch.number}`, where].filter(Boolean).join(', ')}</small> : <span className="cover-ch">{course && <Course c={w.course.get(g.course_id)} />} {g.ch ? w.chapterName(g.ch) : g.title}{where && <small className="muted"> {where}</small>}</span>}{g.topics.length > 0 && <span className="cover-topics">{g.topics.map((x) => <Check2 key={x.topic_id} checked={done.has(x.topic_id)} disabled={!w.topic.has(x.topic_id)} onChange={(on) => tick(x.topic_id, on)}>{x.title}</Check2>)}</span>}</li>;
    })}</ul>
  );
}
export function SessionRow({ s, w, full }) {
  const { act, today, time } = useApp();
  const [edit, setEdit] = useState(false);
  const c = w.course.get(s.course_id);
  const late = isMissed(s, today, time);
  const now = s.date === today && s.start_time <= time && time < s.end_time;
  const drop = (d) => ({ ...d, sessions: d.sessions.filter((x) => x.id !== s.id) });
  return (
    <div className={cx('session', s.done && 'done', late && 'missed', now && !s.done && 'now', c ? 'c-' + c.color : 'c-grey')}>
      <button type="button" className="todo-body" onClick={() => setEdit(true)}>
        <span><SessionName s={s} w={w} /></span>
        <small><Times date={s.date} start={s.start_time} end={s.end_time} />{s.auto && <span className="auto" data-tip="Made by the study planner from your rules">Auto</span>}{s.carry && <span className="auto carry">Catch-up</span>}{s.spent > 0 && <span>{duration(s.spent)} done</span>}{s.missed === 'carried' && <span>Added to the next days</span>}{late && <span className="late">Missed</span>}</small>
      </button>
      <span className="session-do">
        <PartTicks s={s} />
        {!s.done && s.date === today && <Btn kind={now ? 'primary' : ''} icon={Play} onClick={() => go(`focus/${s.id}`)} aria-label={now ? 'Start now' : 'Start'} data-tip="Start the focus timer"><span className="start-word">{now ? 'Start now' : 'Start'}</span></Btn>}
        {full && s.date >= today && !s.done && <Btn icon={s.notify ? Bell : BellOff} tip={s.notify ? 'Reminder is on' : 'Reminder is off'} onClick={() => act('session.save', { id: s.id, notify: !s.notify }, { now: (d) => ({ ...d, sessions: d.sessions.map((x) => (x.id === s.id ? { ...x, notify: !s.notify } : x)) }) })} />}
        {full && <Btn icon={Trash2} tip="Skip this session" onClick={() => act('session.delete', { id: s.id }, { now: drop })} />}
      </span>
      {full && <Covers s={s} w={w} />}
      {edit && <SessionDialog s={s} onClose={() => setEdit(false)} />}
    </div>
  );
}
export function SessionDialog({ s, onClose }) {
  const { data, act } = useApp();
  const w = useWorld();
  const [v, set] = useState({ title: '', course_id: null, start_time: '20:00', end_time: '21:00', notify: true, ...s });
  const [split, setSplit] = useState(s.id ? s.math_min : null); // minutes of math; null = follow the course
  const [error, setError] = useState('');
  const up = (k) => (x) => { setError(''); set({ ...v, [k]: x }); };
  const c = data.courses.find((x) => x.id === v.course_id);
  const len = Math.max(0, lengthOf(v));
  const math = Math.min(len, split ?? (c?.my_type === 'math' ? len : c?.my_type === 'both' ? Math.round((len * (100 - c.read_share)) / 500) * 5 : 0));
  const save = async () => { const r = await act('session.save', { ...v, math_min: math }, { silent: true }); if (r?.error) setError(r.error); else if (r) onClose(); };
  const j = data.journal.find((x) => x.session_id && x.session_id === s.id);
  return (
    <Dialog title={s.id ? 'Edit study session' : 'Add a study session'} onClose={onClose} foot={<>{s.id && <DoBtn kind="quiet" icon={Trash2} run={async () => { if (await act('session.delete', { id: s.id })) onClose(); }}>Remove</DoBtn>}<Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={save}>Save session</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form">
        <Field k="form.session.title" wide need><Input value={v.title} onChange={up('title')} /></Field>
        <Field k="form.session.course_id"><Select empty value={v.course_id} onChange={(x) => { up('course_id')(x); setSplit(null); }} options={data.courses.map((x) => [x.id, x.title])} /></Field>
        <Field k="form.session.date"><Input type="date" value={v.date} onChange={up('date')} /></Field>
        <Field k="form.session.start_time"><Input type="time" value={v.start_time} onChange={up('start_time')} /></Field>
        <Field k="form.session.end_time"><Input type="time" value={v.end_time} onChange={up('end_time')} /></Field>
        {len > 0 && v.kind !== 'assignment' && <Field label="Reading and math" wide group tip="Move it to change how this session is split."><div className="split"><span>Read {duration(len - math)}</span><input type="range" min={0} max={len} step={5} value={len - math} aria-label="Minutes of reading" onChange={(e) => setSplit(len - Number(e.target.value))} /><span>Math {duration(math)}</span></div></Field>}
        <div className="field wide"><Switch checked={v.notify} onChange={up('notify')} tip="Shows it under Notifications and reminds you when it starts.">Remind me about this session</Switch></div>
      </div>
      {!!s.topics?.length && <><h3>What to study</h3><Covers s={s} w={w} /></>}
      {s.auto && <p className="muted small">Made by the study planner. Once you edit it, the planner leaves it where you put it.</p>}
      {j && <><h3>Journal</h3><NoteEditor value={j.body} placeholder="What did you do?" onSave={(body) => act('journal.save', { id: j.id, body })} /></>}
    </Dialog>
  );
}

// ---- asked when something was missed ----
export function MissedBar() {
  const { data, act, today, time } = useApp();
  const study = data.me.study || DEFAULT_STUDY;
  const [days, setDays] = useState(study.missed_days || 3);
  const [always, setAlways] = useState(false);
  const list = data.sessions.filter((s) => s.date >= addDays(today, -3) && isMissed(s, today, time) && missedMinutes(s) >= 5);
  if (!list.length || study.missed === 'drop' || study.missed === 'auto' || !study.auto) return null;
  const min = list.reduce((n, s) => n + missedMinutes(s), 0);
  const ids = list.map((s) => s.id);
  return (
    <section className="missedbar">
      <div><b>You missed {duration(min)} of study</b><p className="muted">{list.slice(0, 3).map((s) => s.title).join('; ')}{list.length > 3 && ` and ${list.length - 3} more`}</p></div>
      <p className="sentence">Add it to the next <Num label="Days" value={days} min={1} max={14} onChange={setDays} unit={days === 1 ? 'day' : 'days'} /> with more on the first day?</p>
      <div className="row-actions"><DoBtn kind="primary" run={() => act('missed.carry', { ids, days: days || 1, always }, { ok: `${duration(min)} added to your next sessions` })}>Add it</DoBtn><DoBtn run={() => act('missed.drop', { ids })}>Let it go</DoBtn><Check2 checked={always} onChange={setAlways}>Always do this for me</Check2></div>
    </section>
  );
}

// ---- theory, math or both ----
export function CourseTypes({ ask }) {
  const { data, act, t } = useApp();
  const save = (c, type, share) => act('course.type', { course_id: c.id, type, share }, { now: (d) => ({ ...d, courses: d.courses.map((x) => (x.id === c.id ? { ...x, my_type: type, read_share: share, type_chosen: true } : x)) }) });
  const done = () => act('profile.save', { prefs: { types_asked: true } }, { now: (d) => ({ ...d, me: { ...d.me, prefs: { ...d.me.prefs, types_asked: true } } }) });
  return (
    <section className={ask ? 'typesask' : ''}>
      {ask && <><h2>{t('types.title')}</h2><p className="muted">{t('types.body')}</p></>}
      <div className="types">{data.courses.map((c) => (
        <div key={c.id}>
          <Course c={c} /><span className="types-name">{c.title}</span>
          <Seg label={`How to study ${c.title}`} value={c.my_type} onChange={(x) => save(c, x, c.read_share)} options={STUDY_TYPES} />
          {!ask && <Weight value={c.weight} label={c.title} onChange={(weight) => act('course.prefs', { course_id: c.id, weight }, { now: (d) => ({ ...d, courses: d.courses.map((x) => (x.id === c.id ? { ...x, weight } : x)) }) })} />}
          {c.my_type === 'both' && <div className="split"><span>Read {c.read_share}%</span><input type="range" min={10} max={90} step={10} defaultValue={c.read_share} aria-label={`Share of reading for ${c.title}`} onPointerUp={(e) => save(c, 'both', Number(e.target.value))} onKeyUp={(e) => save(c, 'both', Number(e.target.value))} /><span>Math {100 - c.read_share}%</span></div>}
        </div>
      ))}</div>
      {ask && <Btn kind="primary" onClick={done}>Done</Btn>}
      {!ask && <p className="muted small">The bars are the weight of a course in your study plan. A heavier course comes up more often in daily reading, and its exams get more time.</p>}
    </section>
  );
}

export default function Study({ tab = 'plan' }) {
  const { data, today, t, refresh, say } = useApp();
  const w = useWorld();
  const study = data.me.study || DEFAULT_STUDY;
  const [rules, setRules] = useState(false);
  const [add, setAdd] = useState(null);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const past = data.sessions.filter((s) => s.date >= addDays(today, -7) && s.date < today);
  const doneMin = [...past, ...data.sessions.filter((s) => s.date === today)].reduce((n, s) => n + partsOf(s).filter((p) => p.done).reduce((m, p) => m + p.min, 0), 0);
  const nofit = data.me.plan_missed || [];
  const active = planActive(study);
  return (
    <Page title={t('study.title')} tip={t('study.tip')} actions={<><Btn icon={Plus} onClick={() => setAdd({ date: today })}>Add session</Btn>{active && <DoBtn icon={RefreshCw} tip="Build the plan again from your rules" run={async () => { if (await refresh({ force: true })) say('Plan rebuilt'); }} />}<Btn kind={study.auto ? '' : 'primary'} icon={Pencil} onClick={() => setRules(true)}>{study.auto ? 'My rules' : 'Set up auto plan'}</Btn></>}>
      <Tabs label="Study sections" value={tab} onChange={(v) => go(v === 'plan' ? 'study' : `study/${v}`)} options={[['plan', 'Plan'], ['build', t('plan.title'), study.rules.filter((r) => r.type === 'plan').length], ['courses', 'Courses and weight'], ['journal', t('journal.title'), data.journal.length]]} />
      {tab === 'journal' && <Journal w={w} />}
      {tab === 'courses' && <CourseTypes />}
      {tab === 'build' && <Builder />}
      {tab === 'plan' && <>
        {!!data.courses.length && !data.me.prefs.types_asked && <CourseTypes ask />}
        {!active && <div className="pitch"><p>{t('study.off')}</p></div>}
        <MissedBar />
        {active && !!nofit.length && <details className="warnbox"><summary>{nofit.length} {nofit.length === 1 ? 'session does' : 'sessions do'} not fit in your free time</summary><ul className="plain">{nofit.slice(0, 12).map((m, i) => <li key={i}>{niceDate(m.date)}: {m.title}, {duration(m.minutes)} left over {m.reason === 'cap' ? '(over your daily limit)' : '(no free time in your study hours)'}</li>)}</ul><p className="muted small">Add more study hours, raise the daily limit or lower the minutes in your rules.</p></details>}
        {doneMin > 0 && <p className="muted">You studied {duration(doneMin)} in the last 7 days.</p>}
        <div className="plan">
          {days.map((d) => {
            const list = data.sessions.filter((s) => s.date === d);
            const events = w.occ(d, d).filter((o) => (w.isTask(o) || o.group_id) && !o.cancelled);
            if (!list.length && !events.length && d !== today) return null;
            return (
              <section key={d}>
                <h2><span>{d === today || d === addDays(today, 1) ? relativeDay(d, today) : DAYS_SHORT[weekdayOf(d)]}</span> <span className="muted">{niceDate(d, { weekday: false })}</span>{!!list.length && <span className="total">{duration(list.reduce((n, s) => n + lengthOf(s), 0))}</span>}<Btn icon={Plus} tip="Add a session on this day" onClick={() => setAdd({ date: d })} /></h2>
                {events.map((o) => <a key={o.key} className={cx('exambar', 'c-' + w.colour(o))} href={`#/item/${o.item_id}/${o.orig_date}`}>{w.name(o)}, {w.clock(o.start) || 'any time'}</a>)}
                {list.map((s) => <SessionRow key={s.id} s={s} w={w} full />)}
                {!list.length && !events.length && <p className="muted">Nothing planned today.</p>}
              </section>
            );
          })}
        </div>
        {!!past.length && <details className="more"><summary>Last 7 days</summary><div className="list">{[...past].reverse().map((s) => <div key={s.id}><small className="muted">{niceDate(s.date)}</small><SessionRow s={s} w={w} /></div>)}</div></details>}
      </>}
      {rules && <RulesDialog study={study} onClose={() => setRules(false)} />}
      {add && <SessionDialog s={add} onClose={() => setAdd(null)} />}
    </Page>
  );
}

function Journal({ w }) {
  const { data, act, today, t } = useApp();
  const [body, setBody] = useState('');
  const [course, setCourse] = useState(null);
  const [only, setOnly] = useState(null);
  const [ask, setAsk] = useAsk();
  const list = data.journal.filter((j) => !only || j.course_id === only);
  const days = [...new Set(list.map((j) => j.date))];
  return (
    <>
      <div className="journal-new"><Field k="form.journal.body"><Area rows={3} value={body} onChange={setBody} /></Field><div className="bar"><Select aria-label="Course" empty="No course" value={course} onChange={setCourse} options={data.courses.map((c) => [c.id, c.title])} /><DoBtn kind="primary" disabled={!body.trim()} run={async () => { if (await act('journal.save', { date: today, course_id: course, body }, { ok: 'Saved in your journal' })) setBody(''); }}>Add to journal</DoBtn></div></div>
      {!!data.journal.length && <div className="bar"><Select aria-label="Show" empty="All courses" value={only} onChange={setOnly} options={data.courses.map((c) => [c.id, c.title])} /></div>}
      {!list.length && <Empty>{data.journal.length ? 'Nothing for this course yet.' : 'Your journal is empty. It also fills up from the focus timer.'}</Empty>}
      <div className="log">{days.map((d) => <section key={d}><h2>{niceDate(d)}</h2><div>{list.filter((j) => j.date === d).map((j) => (
        <article key={j.id} className={cx('jrow', w.course.get(j.course_id) && 'c-' + w.course.get(j.course_id).color)}>
          <header><Course c={w.course.get(j.course_id)} /> <b>{j.title || t('form.journal.body.label')}</b>{j.spent > 0 && <span className="muted">{duration(j.spent)}</span>}<Btn icon={Trash2} tip="Delete entry" onClick={() => setAsk({ title: 'Delete this journal entry?', yes: 'Delete entry', onYes: () => act('journal.delete', { id: j.id }) })} /></header>
          <NoteEditor value={j.body} placeholder={t('form.journal.body.hint')} onSave={(x) => act('journal.save', { id: j.id, body: x })} />
        </article>
      ))}</div></section>)}</div>
      {ask}
    </>
  );
}

// ---- the rules window ----
const HOW = {
  daily: 'A steady habit. It moves to the next chapter when you finish one.',
  before: 'Every chapter of the syllabus is shared out over these days, and the last day is for revision.',
  tomorrow: 'More time on the evening before.',
  after_class: 'A short look back at what was taught that day.',
};
export function RulesDialog({ study, onClose, first }) {
  const { data, act, today, time, t } = useApp();
  const w = useWorld();
  const [v, set] = useState(() => structuredClone({ ...DEFAULT_STUDY, ...study, auto: first ? true : study.auto || !data.me.plan_sig }));
  const [tab, setTab] = useState('rules');
  const [error, setError] = useState('');
  const start = data.app.week_start;
  const rule = (i, p) => set({ ...v, rules: v.rules.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const win = (i, p) => set({ ...v, windows: v.windows.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const marked = data.tags.filter((x) => x.kind === 'exam' || x.kind === 'deadline');

  // The same planner the server uses, run on the draft: the preview changes with every tap.
  const draft = useDeferredValue(v);
  const plan = useMemo(() => {
    if (!planActive(draft)) return { sessions: [], missed: [] };
    const num = (x, d) => Number(x) || d;
    const clean = { ...draft, session: num(draft.session, 50), cap: num(draft.cap, 210), rest: Number(draft.rest) || 0, windows: draft.windows.filter((x) => x.start && x.end), rules: draft.rules.map((r) => ({ ...r, minutes: num(r.minutes, 5), lead: num(r.lead, 1) })) };
    return buildPlan(planInput(data, w, today, time, clean, 7));
  }, [draft, data, today, time, w]);

  // How far each rule has come this week. Moves when a session is ticked off or missed.
  const week = startOfWeek(today, start);
  const progress = (id) => {
    const l = data.sessions.filter((s) => ruleOf(s) === id && s.date >= week && s.date <= addDays(week, 6));
    const all = l.reduce((n, s) => n + lengthOf(s), 0);
    const done = l.reduce((n, s) => n + partsOf(s).filter((p) => p.done).reduce((m, p) => m + p.min, 0), 0);
    const day = l.filter((s) => s.date === today);
    return { all, done, today: day.length ? (day.every((s) => s.done) ? 'done' : day.some((s) => isMissed(s, today, time)) ? 'missed' : 'open') : null };
  };
  const save = async () => { const r = await act('study.save', { study: v }, { silent: true }); if (r?.error) setError(r.error); else if (r) onClose(); };
  const add = (type) => { set({ ...v, rules: [...v.rules, { id: 'n' + Date.now().toString(36), type, on: true, notify: true, minutes: type === 'after_class' ? 20 : 45, days: [0, 1, 2, 3, 4, 5, 6], focus: 'rotate', lead: 4, ramp: false, tags: 'exam' }] }); };
  const total = plan.sessions.reduce((n, s) => n + lengthOf(s), 0);
  const chips = (r, i) => {
    const has = (x) => (Array.isArray(r.tags) ? r.tags.includes(x.id) : x.kind === (r.tags || 'exam'));
    return <span className="tagpick">{marked.map((x) => <button type="button" key={x.id} className={cx('tag', 'c-' + x.color)} aria-pressed={has(x)} onClick={() => { const cur = marked.filter(has).map((y) => y.id); const next = cur.includes(x.id) ? cur.filter((y) => y !== x.id) : [...cur, x.id]; if (next.length) rule(i, { tags: next }); }}>{x.name}</button>)}</span>;
  };
  return (
    <Dialog wide title="Study plan rules" onClose={onClose} foot={<><span className="foot-left plan-sum">{v.auto ? <><b>{duration(total)}</b> in the next 7 days, {plan.sessions.length} sessions{plan.missed.length > 0 && <span className="late">, {plan.missed.length} do not fit</span>}</> : 'Auto plan is off'}</span><Btn onClick={onClose}>{first ? 'Not now' : 'Cancel'}</Btn><DoBtn kind="primary" run={save}>{v.auto ? 'Save plan' : 'Save'}</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      <Switch checked={v.auto} onChange={(auto) => set({ ...v, auto })} tip="When off, only the sessions you add yourself stay.">Plan my study time automatically</Switch>
      {v.auto && <>
        <div className="presets" role="group" aria-label="Start from">{PRESETS.map(([name, about, p]) => <button type="button" key={name} onClick={() => set(applyPreset(v, p))}><b>{name}</b><small>{about}</small></button>)}</div>
        <Tabs label="Rules" value={tab} onChange={setTab} options={[['rules', 'What to plan'], ['hours', 'My free hours'], ['courses', 'Courses and weight'], ['more', 'Missed and limits'], ['preview', 'Preview', plan.sessions.length]]} />
        {tab === 'rules' && <div className="rulecards">
          {v.rules.map((r, i) => {
            if (r.type === 'plan') return null; // these have a screen of their own
            const p = progress(r.id);
            return (
              <section key={r.id} className={cx('rulecard', !r.on && 'offrule')}>
                <div className="rule-top"><Switch checked={r.on} onChange={(on) => rule(i, { on })}>{r.item_id ? `Prepare for ${r.label || 'one event'}` : RULE_TYPES[r.type]}</Switch>{r.on && <Btn icon={r.notify !== false ? Bell : BellOff} tip={r.notify !== false ? 'Reminders for these sessions are on' : 'Reminders for these sessions are off'} onClick={() => rule(i, { notify: r.notify === false })} />}<Btn icon={Trash2} tip="Remove rule" onClick={() => set({ ...v, rules: v.rules.filter((_, j) => j !== i) })} /></div>
                {r.on && <>
                  <p className="muted small">{HOW[r.type]}</p>
                  <div className="rule-set">
                    {r.type === 'before' && <label><span>Start</span><Num label="Days before" value={r.lead} max={45} onChange={(lead) => rule(i, { lead })} unit={r.lead === 1 ? 'day before' : 'days before'} /></label>}
                    <label><span>{r.type === 'after_class' ? 'For each course' : r.type === 'tomorrow' ? 'Extra time' : 'Each day'}</span><Num label="Minutes" value={r.minutes} min={5} step={5} onChange={(minutes) => rule(i, { minutes })} unit="min" /></label>
                    {r.type === 'daily' && <label><span>What</span><Select aria-label="What to read" value={r.focus} onChange={(focus) => rule(i, { focus })} options={[['rotate', 'A different course each day'], ['weak', 'The course I know least'], ['tomorrow', "One of tomorrow's courses"], ...data.courses.map((c) => [c.id, `Only ${c.title}`])]} /></label>}
                  </div>
                  {r.type === 'daily' && <DayPick value={r.days} onChange={(d) => rule(i, { days: d })} start={start} />}
                  {(r.type === 'before' || r.type === 'tomorrow') && !r.item_id && chips(r, i)}
                  {r.type === 'before' && <Check2 checked={r.ramp} onChange={(ramp) => rule(i, { ramp })}>Start light and do more each day</Check2>}
                  {p.all > 0 && <div className="rule-prog"><span className="meter"><i style={{ width: `${(p.done / p.all) * 100}%` }} /></span><small>{duration(p.done)} of {duration(p.all)} this week{p.today === 'done' && <b className="state green"> Done for today</b>}{p.today === 'missed' && <b className="state red"> Missed today</b>}{p.today === 'open' && ' Still to do today'}</small></div>}
                </>}
              </section>
            );
          })}
          <p className="muted small">Add another rule</p>
          <div className="row-actions">{EASY_RULES.map((k) => <Btn key={k} icon={Plus} onClick={() => add(k)}>{RULE_TYPES[k]}</Btn>)}</div>
          {!first && <p className="muted small">For chosen chapters, topics and hours, use the <button type="button" className="linkish" onClick={() => { onClose(); go('study/build'); }}>{t('plan.title')}</button>.</p>}
        </div>}
        {tab === 'hours' && <div>
          <p className="muted">Sessions only go into these hours, around your classes, your own routine and group work.</p>
          {v.windows.map((x, i) => <div className="rule" key={i}><DayPick value={x.days} onChange={(days) => win(i, { days })} start={start} /><div className="sentence">from <input type="time" className="input" aria-label="From" value={x.start || ''} onChange={(e) => win(i, { start: e.target.value })} /> to <input type="time" className="input" aria-label="To" value={x.end || ''} onChange={(e) => win(i, { end: e.target.value })} /><Btn icon={Trash2} tip="Remove these hours" onClick={() => set({ ...v, windows: v.windows.filter((_, j) => j !== i) })} /></div></div>)}
          {!v.windows.length && <p className="warn">Add at least one block of hours, or nothing can be planned.</p>}
          <Btn icon={Plus} onClick={() => set({ ...v, windows: [...v.windows, { days: [5, 6], start: '10:00', end: '13:00' }] })}>Add hours</Btn>
        </div>}
        {tab === 'courses' && <><Switch checked={v.by_marks !== false} onChange={(by_marks) => set({ ...v, by_marks })} tip="Taken from the course outline. A 20-mark mid-term gets more time than a 5-mark quiz.">More time for exams that decide more marks</Switch><CourseTypes /></>}
        {tab === 'more' && <div>
          <h3>When I miss a session</h3>
          <Seg label="When I miss a session" value={v.missed} onChange={(missed) => set({ ...v, missed })} options={[['ask', 'Ask me'], ['auto', 'Add it by itself'], ['drop', 'Let it go']]} />
          {v.missed !== 'drop' && <p className="sentence">Spread it over <Num label="Days" value={v.missed_days} max={14} onChange={(missed_days) => set({ ...v, missed_days })} unit="days" /></p>}
          <h3>Limits</h3>
          <div className="rule-set">{[['session', 15, 180, 5], ['rest', 0, 60, 5], ['cap', 15, 900, 15]].map(([k, a, b, st]) => <Field key={k} k={`form.study.${k}`} group><Num label={k} value={v[k]} min={a} max={b} step={st} onChange={(x) => set({ ...v, [k]: x })} unit="min" /></Field>)}</div>
        </div>}
        {tab === 'preview' && <Preview plan={plan} w={w} today={today} />}
      </>}
    </Dialog>
  );
}
export function Preview({ plan, w, today, count = 7, compact }) {
  const days = Array.from({ length: count }, (_, i) => addDays(today, i));
  return (
    <div className="preview">
      {!compact && <p className="muted small">What your rules give right now, before saving.</p>}
      {days.map((d) => { const l = plan.sessions.filter((s) => s.date === d); if (compact && !l.length && !plan.missed.some((m) => m.date === d)) return null; return <section key={d}><h3>{relativeDay(d, today) === 'Today' ? 'Today' : niceDate(d)} <span className="muted">{l.length ? duration(l.reduce((n, s) => n + lengthOf(s), 0)) : 'Free'}</span></h3>{l.map((s, i) => { const c = w.course.get(s.course_id); return <div key={i} className={cx('pv', c ? 'c-' + c.color : 'c-grey')}><Times date="" start={s.start_time} end={s.end_time} /><span>{s.title}</span><small>{partsOf(s).map((p) => `${p.label} ${duration(p.min)}`).join(', ')}</small></div>; })}{plan.missed.filter((m) => m.date === d).map((m, i) => <p key={i} className="late small">{m.title}: {duration(m.minutes)} does not fit</p>)}</section>; })}
    </div>
  );
}
export { EventName, Section, toMin };
