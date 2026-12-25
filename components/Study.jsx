'use client';
// Study plan: the rules the student sets, and the week they produce.
import { useState } from 'react';
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useApp, useWorld } from './store.jsx';
import { Btn, Check2, DayPick, Dialog, DoBtn, Empty, Field, Help, Input, Page, Section, Select, Switch, cx } from './ui.jsx';
import { DEFAULT_STUDY, RULE_TYPES } from '../shared/planner.js';
import { DAYS_SHORT, addDays, duration, niceDate, relativeDay, toMin, weekdayOf } from '../shared/schedule.js';

const len = (s) => (s.start_time && s.end_time ? toMin(s.end_time) - toMin(s.start_time) : 0);

export function SessionRow({ s, w, full }) {
  const { act, today, time } = useApp();
  const [edit, setEdit] = useState(false);
  const c = w.course.get(s.course_id);
  const missed = !s.done && (s.date < today || (s.date === today && s.end_time <= time));
  const drop = (d) => ({ ...d, sessions: d.sessions.filter((x) => x.id !== s.id) });
  return (
    <div className={cx('session', s.done && 'done', missed && 'missed', c && 'c-' + c.color)}>
      <Check2 checked={s.done} aria-label={`Done: ${s.title}`} onChange={(done) => act('session.save', { id: s.id, done }, { now: (d) => ({ ...d, sessions: d.sessions.map((x) => (x.id === s.id ? { ...x, done } : x)) }) })} />
      <button type="button" className="todo-body" onClick={() => setEdit(true)}><span>{s.title}</span><small><span>{w.span(s.start_time, s.end_time)}</span>{full && <span>{duration(len(s))}</span>}{!s.auto && <span>Added by you</span>}{missed && s.date === today && <span className="late">Time passed</span>}</small></button>
      {full && <Btn icon={Trash2} tip="Skip this session" onClick={() => act('session.delete', { id: s.id }, { now: drop })} />}
      {edit && <SessionDialog s={s} onClose={() => setEdit(false)} />}
    </div>
  );
}
function SessionDialog({ s, onClose }) {
  const { data, act } = useApp();
  const [v, set] = useState({ title: '', course_id: null, start_time: '20:00', end_time: '21:00', ...s });
  const [error, setError] = useState('');
  const up = (k) => (x) => { setError(''); set({ ...v, [k]: x }); };
  const save = async () => { const r = await act('session.save', v, { silent: true }); if (r?.error) setError(r.error); else if (r) onClose(); };
  return (
    <Dialog title={s.id ? 'Edit study session' : 'Add a study session'} onClose={onClose} foot={<>{s.id && <DoBtn kind="quiet" icon={Trash2} run={async () => { if (await act('session.delete', { id: s.id })) onClose(); }}>Remove</DoBtn>}<Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={save}>Save session</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form">
        <Field k="form.session.title" wide need><Input value={v.title} onChange={up('title')} /></Field>
        <Field k="form.session.course_id"><Select empty value={v.course_id} onChange={up('course_id')} options={data.courses.map((c) => [c.id, c.title])} /></Field>
        <Field k="form.session.date"><Input type="date" value={v.date} onChange={up('date')} /></Field>
        <Field k="form.session.start_time"><Input type="time" value={v.start_time} onChange={up('start_time')} /></Field>
        <Field k="form.session.end_time"><Input type="time" value={v.end_time} onChange={up('end_time')} /></Field>
      </div>
      {s.auto && <p className="muted small">Once you edit it, the planner leaves this session where you put it.</p>}
    </Dialog>
  );
}

export default function Study() {
  const { data, act, today, t, refresh, say } = useApp();
  const w = useWorld();
  const study = data.me.study || DEFAULT_STUDY;
  const [rules, setRules] = useState(false);
  const [add, setAdd] = useState(null);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const past = data.sessions.filter((s) => s.date >= addDays(today, -7) && s.date < today);
  const doneMin = [...past, ...data.sessions.filter((s) => s.date === today)].filter((s) => s.done).reduce((n, s) => n + len(s), 0);
  const missed = data.me.plan_missed || [];
  return (
    <Page title={t('study.title')} tip={t('study.tip')} actions={<><Btn icon={Plus} onClick={() => setAdd({ date: today })}>Add session</Btn>{study.auto && <DoBtn icon={RefreshCw} tip="Build the plan again from your rules" run={async () => { if (await refresh({ force: true })) say('Plan rebuilt'); }} />}<Btn kind={study.auto ? '' : 'primary'} icon={Pencil} onClick={() => setRules(true)}>{study.auto ? 'My rules' : 'Set up auto plan'}</Btn></>}>
      {!study.auto && <div className="pitch"><p>{t('study.off')}</p></div>}
      {study.auto && !!missed.length && <details className="warnbox"><summary>{missed.length} {missed.length === 1 ? 'session does' : 'sessions do'} not fit in your free time</summary><ul className="plain">{missed.slice(0, 12).map((m, i) => <li key={i}>{niceDate(m.date)}: {m.title}, {duration(m.minutes)} left over {m.reason === 'cap' ? '(over your daily limit)' : '(no free time in your study hours)'}</li>)}</ul><p className="muted small">Add more study hours, raise the daily limit or lower the minutes in your rules.</p></details>}
      {doneMin > 0 && <p className="muted">You studied {duration(doneMin)} in the last 7 days.</p>}
      <div className="plan">
        {days.map((d) => {
          const list = data.sessions.filter((s) => s.date === d);
          const exams = w.occ(d, d).filter((o) => w.isTask(o) && !o.cancelled);
          if (!list.length && !exams.length && d !== today) return null;
          return (
            <section key={d}>
              <h2><span>{d === today || d === addDays(today, 1) ? relativeDay(d, today) : DAYS_SHORT[weekdayOf(d)]}</span> <span className="muted">{niceDate(d, { weekday: false })}</span>{!!list.length && <span className="total">{duration(list.reduce((n, s) => n + len(s), 0))}</span>}<Btn icon={Plus} tip="Add a session on this day" onClick={() => setAdd({ date: d })} /></h2>
              {exams.map((o) => <a key={o.key} className={cx('exambar', 'c-' + o.tag.color)} href={`#/item/${o.item_id}/${o.orig_date}`}>{w.name(o)}, {w.clock(o.start) || 'any time'}</a>)}
              {list.map((s) => <SessionRow key={s.id} s={s} w={w} full />)}
              {!list.length && !exams.length && <p className="muted">Nothing planned today.</p>}
            </section>
          );
        })}
      </div>
      {!!past.length && <details className="more"><summary>Last 7 days</summary><div className="list">{[...past].reverse().map((s) => <div key={s.id}><small className="muted">{niceDate(s.date)}</small><SessionRow s={s} w={w} /></div>)}</div></details>}
      {rules && <RulesDialog study={study} onClose={() => setRules(false)} />}
      {add && <SessionDialog s={add} onClose={() => setAdd(null)} />}
    </Page>
  );
}

const Num = ({ value, onChange, min = 1, max = 600, step = 1, label }) => <input className="input num" type="number" inputMode="numeric" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />;

export function RulesDialog({ study, onClose, first }) {
  const { data, act } = useApp();
  const [v, set] = useState(() => structuredClone(first ? { ...study, auto: true } : { ...study, auto: study.auto || !data.me.plan_sig }));
  const [error, setError] = useState('');
  const start = data.app.week_start;
  const rule = (i, p) => set({ ...v, rules: v.rules.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const win = (i, p) => set({ ...v, windows: v.windows.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const tagOpts = [['exam', 'any exam'], ['deadline', 'any deadline'], ...data.tags.filter((x) => x.kind === 'exam' || x.kind === 'deadline').map((x) => ['t' + x.id, x.name])];
  const tagVal = (r) => (Array.isArray(r.tags) ? 't' + r.tags[0] : r.tags);
  const setTag = (i, x) => rule(i, { tags: /^t\d+$/.test(x) ? [Number(x.slice(1))] : x });
  const save = async () => { const r = await act('study.save', { study: v }, { silent: true }); if (r?.error) setError(r.error); else if (r) onClose(); };
  const add = (type) => set({ ...v, rules: [...v.rules, { id: 'n' + Date.now().toString(36), type, on: true, minutes: type === 'after_class' ? 20 : 45, days: [0, 1, 2, 3, 4, 5, 6], focus: 'rotate', lead: 4, ramp: false, tags: 'exam' }] });
  return (
    <Dialog wide title="Study plan rules" onClose={onClose} foot={<><Btn onClick={onClose}>{first ? 'Not now' : 'Cancel'}</Btn><DoBtn kind="primary" run={save}>{v.auto ? 'Save and build plan' : 'Save'}</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      <Switch checked={v.auto} onChange={(auto) => set({ ...v, auto })} tip="When off, only the sessions you add yourself stay.">Plan my study time automatically</Switch>
      <fieldset disabled={!v.auto} className="rules">
        <Section title="When can you study?" tip="The planner only uses these hours, and skips classes and your own routine inside them." actions={<Btn icon={Plus} onClick={() => set({ ...v, windows: [...v.windows, { days: [5, 6], start: '10:00', end: '13:00' }] })}>Add hours</Btn>}>
          {v.windows.map((x, i) => (
            <div className="rule" key={i}><DayPick value={x.days} onChange={(days) => win(i, { days })} start={start} /><div className="sentence">from <input type="time" className="input" aria-label="From" value={x.start || ''} onChange={(e) => win(i, { start: e.target.value })} /> to <input type="time" className="input" aria-label="To" value={x.end || ''} onChange={(e) => win(i, { end: e.target.value })} /><Btn icon={Trash2} tip="Remove these hours" onClick={() => set({ ...v, windows: v.windows.filter((_, j) => j !== i) })} /></div></div>
          ))}
          {!v.windows.length && <p className="warn">Add at least one block of hours, or nothing can be planned.</p>}
        </Section>
        <Section title="What should be planned?">
          {v.rules.map((r, i) => (
            <div className={cx('rule', !r.on && 'offrule')} key={r.id}>
              <div className="rule-top"><Switch checked={r.on} onChange={(on) => rule(i, { on })}>{r.item_id ? `Prepare for ${r.label || 'one event'}` : RULE_TYPES[r.type]}</Switch><Btn icon={Trash2} tip="Remove rule" onClick={() => set({ ...v, rules: v.rules.filter((_, j) => j !== i) })} /></div>
              {r.on && <div className="sentence">
                {r.type === 'daily' && <>Read <Num label="Minutes" value={r.minutes} onChange={(minutes) => rule(i, { minutes })} step={5} /> minutes, <Select aria-label="What to read" value={r.focus} onChange={(focus) => rule(i, { focus })} options={[['rotate', 'a different course each day'], ['weak', 'the course I know least'], ['tomorrow', "one of tomorrow's courses"], ...data.courses.map((c) => [c.id, `only ${c.title}`])]} /> on <DayPick value={r.days} onChange={(days) => rule(i, { days })} start={start} /></>}
                {r.type === 'before' && <>Start <Num label="Days before" value={r.lead} max={45} onChange={(lead) => rule(i, { lead })} /> days before {r.item_id ? 'it' : <Select aria-label="Which events" value={tagVal(r)} onChange={(x) => setTag(i, x)} options={tagOpts} />}, <Num label="Minutes" value={r.minutes} onChange={(minutes) => rule(i, { minutes })} step={5} /> minutes a day <Check2 checked={r.ramp} onChange={(ramp) => rule(i, { ramp })}>build up each day</Check2></>}
                {r.type === 'tomorrow' && <>Add <Num label="Minutes" value={r.minutes} onChange={(minutes) => rule(i, { minutes })} step={5} /> more minutes the day before <Select aria-label="Which events" value={tagVal(r)} onChange={(x) => setTag(i, x)} options={tagOpts} /></>}
                {r.type === 'after_class' && <>Spend <Num label="Minutes" value={r.minutes} onChange={(minutes) => rule(i, { minutes })} step={5} /> minutes on each course you had that day</>}
              </div>}
            </div>
          ))}
          <div className="row-actions">{Object.entries(RULE_TYPES).map(([k, l]) => <Btn key={k} icon={Plus} onClick={() => add(k)}>{l}</Btn>)}</div>
        </Section>
        <Section title="Limits">
          <div className="form three">{[['session', 15, 180], ['rest', 0, 60], ['cap', 15, 900]].map(([k, a, b]) => <Field key={k} k={`form.study.${k}`}><Input type="number" min={a} max={b} value={v[k]} onChange={(x) => set({ ...v, [k]: x })} /></Field>)}</div>
          <p className="muted small">All three are in minutes. <Help text="The most in one day covers automatic sessions together with the ones you add." /></p>
        </Section>
      </fieldset>
    </Dialog>
  );
}
