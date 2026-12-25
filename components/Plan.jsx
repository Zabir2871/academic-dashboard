'use client';
// Plan builder: a study plan from chosen courses, chapters, topics, hours and weights, with a live preview.
import { useDeferredValue, useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { go, store, useApp, useWorld } from './store.jsx';
import { Btn, Check2, Course, DayPick, DoBtn, Empty, Field, Input, Num, Seg, Select, Switch, Weight, cx, useAsk } from './ui.jsx';
import { DEFAULT_STUDY, STUDY_TYPES, buildPlan, lengthOf, partsOf, ruleOf } from '../shared/planner.js';
import { worthMap } from '../shared/marks.js';
import { addDays, diffDays, duration, niceDate } from '../shared/schedule.js';
import { Preview } from './Study.jsx';

/** What the planner needs, taken from the data on screen. The server builds the same input. */
export function planInput(data, w, today, time, study, horizon) {
  const kept = data.sessions.filter((s) => s.date >= today && (!s.auto || s.done || s.edited || (s.date === today && s.start_time <= time)));
  return {
    study, today, now: time, horizon, occurrences: w.occ(today, addDays(today, 75)), courses: data.courses, chapters: data.chapters, topics: data.topics, doneTopics: new Set(data.done_topics), progress: data.progress, kept,
    doneKeys: new Set(data.results.filter((r) => r.done).map((r) => `${r.item_id}@${r.date}`)), finished: data.sessions.filter((s) => s.done), carries: data.carries, worth: study.by_marks === false ? {} : worthMap(data.items, data.parts),
  };
}

export function Builder() {
  const { data, act, t, today, time } = useApp();
  const w = useWorld();
  const study = data.me.study || DEFAULT_STUDY;
  const plans = study.rules.filter((r) => r.type === 'plan');
  const [edit, setEdit] = useState(() => { const seed = store.get('plan.seed'); return seed ? blank(data, today, time, seed) : null; });
  const [ask, setAsk] = useAsk();
  if (edit) return <Editor key={edit.id} plan={edit} onClose={() => { store.set('plan.seed', null); setEdit(null); }} />;
  return (
    <>
      <div className="bar"><p className="muted grow">{t('plan.tip')}</p><Btn kind="primary" icon={Plus} disabled={!data.courses.length} onClick={() => setEdit(blank(data, today, time))}>New plan</Btn></div>
      {!plans.length && <Empty>No plans yet. Build one for a mid-term week, a weak course or the holidays.</Empty>}
      <div className="plancards">{plans.map((p) => {
        const l = data.sessions.filter((s) => ruleOf(s) === p.id);
        const all = l.reduce((n, s) => n + lengthOf(s), 0);
        const done = l.reduce((n, s) => n + partsOf(s).filter((x) => x.done).reduce((m, x) => m + x.min, 0), 0);
        const over = p.until < today;
        return (
          <section key={p.id} className={cx('rulecard', (!p.on || over) && 'offrule')}>
            <div className="rule-top"><Switch checked={p.on} onChange={(on) => act('plan.save', { plan: { ...p, on } })}>{p.name || 'My plan'}</Switch><Btn icon={Pencil} tip="Change this plan" onClick={() => setEdit(p)} /><Btn icon={Trash2} tip="Delete this plan" onClick={() => setAsk({ title: `Delete ${p.name || 'this plan'}?`, body: 'Its sessions that are not done yet leave your study plan.', yes: 'Delete plan', onYes: () => act('plan.save', { plan: { id: p.id }, remove: true }) })} /></div>
            <p className="chips">{p.courses.map((c) => <Course key={c.id} c={w.course.get(c.id)} />)}</p>
            <p>{niceDate(p.from)} to {niceDate(p.until)}, {duration(p.minutes)} a day between {w.span(p.start, p.end)}{over && <b className="muted"> Finished</b>}</p>
            {all > 0 && <div className="rule-prog"><span className="meter"><i style={{ width: `${(done / all) * 100}%` }} /></span><small>{duration(done)} of {duration(all)} planned so far is done</small></div>}
          </section>
        );
      })}</div>
      {ask}
    </>
  );
}
function blank(data, today, time, seed) {
  const w = data.me.study?.windows?.find((x) => x.start && x.end) || { start: '19:00', end: '22:00' };
  const first = time > w.end || time > '21:30' ? addDays(today, 1) : today; // too late for today
  return {
    id: 'p' + Date.now().toString(36), type: 'plan', on: true, notify: true, name: seed?.name || '', from: first, until: addDays(first, 6), days: [0, 1, 2, 3, 4, 5, 6], start: w.start, end: w.end, minutes: 90, order: 'mix',
    courses: (seed?.courses || []).map((x) => { const c = data.courses.find((y) => y.id === x.id); return c && pickCourse(data, c, x); }).filter(Boolean),
  };
}
const open = (data, h) => (data.progress[h.id] || 0) < 100;
function pickCourse(data, c, x = {}) {
  const chapters = data.chapters.filter((h) => h.course_id === c.id && open(data, h)).map((h) => ({ id: h.id, weight: 3, topics: null }));
  return { id: c.id, weight: x.weight || c.weight || 3, type: c.my_type, share: c.read_share, chapters };
}

function Editor({ plan, onClose }) {
  const { data, act, today, time, t } = useApp();
  const w = useWorld();
  const [v, set] = useState(plan);
  const [error, setError] = useState('');
  const [openCourse, setOpen] = useState(plan.courses[0]?.id ?? null);
  const up = (k) => (x) => { setError(''); set((s) => ({ ...s, [k]: x })); };
  const course = (id, p) => up('courses')(v.courses.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const exists = data.me.study?.rules.some((r) => r.id === plan.id);
  const exams = w.occ(addDays(today, 1), addDays(today, 60)).filter((o) => o.tag?.kind === 'exam' && !o.cancelled && !w.done(o) && (o.course || o.item.all_courses));
  const fromExam = (key) => {
    const o = exams.find((x) => x.key === key);
    if (!o) return;
    const list = o.item.all_courses ? data.courses : [o.course];
    const picks = o.item.chapter_ids;
    set((s) => ({ ...s, name: w.name(o), from: s.from < o.date ? s.from : today, until: addDays(o.date, -1), courses: list.map((c) => {
      const all = pickCourse(data, c);
      const mine = data.chapters.filter((h) => h.course_id === c.id && picks.includes(h.id));
      return mine.length ? { ...all, chapters: mine.map((h) => { const tp = w.topicsIn(h.id).filter((x) => (o.item.topic_ids || []).includes(x.id)).map((x) => x.id); return { id: h.id, weight: 3, topics: tp.length ? tp : null }; }) } : all;
    }) }));
    setOpen(list[0]?.id);
  };

  const draft = useDeferredValue(v);
  const result = useMemo(() => {
    const min = Number(draft.minutes) || 0;
    if (!draft.courses.length || !draft.from || !draft.until || draft.from > draft.until || !draft.start || !draft.end || draft.start >= draft.end || min < 5) return null;
    const base = data.me.study || DEFAULT_STUDY;
    const study = { ...base, rules: [...base.rules.filter((r) => r.id !== plan.id), { ...draft, minutes: min, on: true }] };
    const days = Math.min(45, Math.max(1, diffDays(today, draft.until) + 1));
    const p = buildPlan(planInput(data, w, today, time, study, days));
    return { sessions: p.sessions.filter((s) => ruleOf(s) === plan.id), missed: p.missed.filter((m) => m.rule === plan.id), days };
  }, [draft, data, w, today, time, plan.id]);
  const total = result?.sessions.reduce((n, s) => n + lengthOf(s), 0) || 0;
  const per = v.courses.map((c) => ({ c: w.course.get(c.id), min: result?.sessions.filter((s) => s.course_id === c.id).reduce((n, s) => n + lengthOf(s), 0) || 0 })).filter((x) => x.c);
  const save = async () => { const r = await act('plan.save', { plan: { ...v, on: true } }, { silent: true, ok: 'Plan added to your study plan' }); if (r?.error) setError(r.error); else if (r) { onClose(); go('study'); } };
  return (
    <div className="builder">
      <div className="builder-set">
        <div className="bar"><Btn icon={ArrowLeft} onClick={onClose}>All plans</Btn>{!!exams.length && <Select aria-label="Fill in from an exam" value={null} onChange={fromExam} empty="Fill in from an exam" options={exams.map((o) => [o.key, `${w.name(o)}, ${niceDate(o.date)}`])} />}</div>
        {error && <p className="error" role="alert">{error}</p>}
        <Field k="form.plan.name"><Input value={v.name} onChange={up('name')} maxLength={60} /></Field>

        <Field k="form.plan.courses" group>
          <div className="pickcourses">{data.courses.map((c) => {
            const x = v.courses.find((y) => y.id === c.id);
            const chapters = data.chapters.filter((h) => h.course_id === c.id);
            const isOpen = x && openCourse === c.id;
            return (
              <section key={c.id} className={cx('c-' + c.color, x && 'on')}>
                <div className="pc-head"><Check2 checked={!!x} onChange={(on) => { up('courses')(on ? [...v.courses, pickCourse(data, c)] : v.courses.filter((y) => y.id !== c.id)); if (on) setOpen(c.id); }}><b>{c.title}</b></Check2>{x && <Btn icon={ChevronDown} className={isOpen ? 'up' : ''} tip={isOpen ? 'Close' : 'Chapters and weights'} aria-expanded={!!isOpen} onClick={() => setOpen(isOpen ? null : c.id)} />}</div>
                {x && <div className="pc-set"><Weight value={x.weight} label={c.title} onChange={(weight) => course(c.id, { weight })} /><Seg label={`How to study ${c.title}`} value={x.type} onChange={(type) => course(c.id, { type })} options={STUDY_TYPES} /></div>}
                {x && x.type === 'both' && <div className="split"><span>Read {x.share}%</span><input type="range" min={10} max={90} step={10} value={x.share} aria-label={`Share of reading for ${c.title}`} onChange={(e) => course(c.id, { share: Number(e.target.value) })} /><span>Math {100 - x.share}%</span></div>}
                {x && !isOpen && <button type="button" className="linkish" onClick={() => setOpen(c.id)}>{x.chapters.length ? `${x.chapters.length} of ${chapters.length} chapters` : 'The whole course'}</button>}
                {isOpen && (chapters.length ? <PickChapters x={x} chapters={chapters} w={w} onChange={(list) => course(c.id, { chapters: list })} /> : <p className="muted small">No syllabus yet, so the whole course gets the time.</p>)}
              </section>
            );
          })}</div>
        </Field>

        <div className="form">
          <Field k="form.plan.from" need><Input type="date" value={v.from} onChange={up('from')} /></Field>
          <Field k="form.plan.until" need><Input type="date" value={v.until} min={v.from} onChange={up('until')} /></Field>
          <Field k="form.plan.days" wide group><DayPick value={v.days} onChange={up('days')} start={data.app.week_start} /></Field>
          <Field k="form.plan.hours" group><div className="sentence hours"><input type="time" className="input" aria-label="From" value={v.start} onChange={(e) => up('start')(e.target.value)} /> to <input type="time" className="input" aria-label="To" value={v.end} onChange={(e) => up('end')(e.target.value)} /></div></Field>
          <Field k="form.plan.minutes" group><Num label="Minutes a day" value={v.minutes} min={10} max={600} step={10} onChange={up('minutes')} unit="min" /></Field>
          <Field k="form.plan.order" wide group><Seg value={v.order} onChange={up('order')} options={[['mix', 'Mixed'], ['order', 'One after another']]} /></Field>
        </div>
        <Switch checked={v.notify !== false} onChange={up('notify')}>Remind me about these sessions</Switch>
      </div>
      <aside className="builder-see">
        <h2>What you get</h2>
        {!result && <p className="muted">Pick at least one course and the days, and the plan appears here.</p>}
        {result && !total && <p className="warn">{result.missed.length ? 'Nothing fits. These hours are full with classes or other plans. Pick other hours.' : 'Nothing is left to study. Everything you picked is finished, or no day fits.'}</p>}
        {total > 0 && <>
          <p><b>{duration(total)}</b> in {result.sessions.length} sessions{result.missed.length > 0 && <span className="late">, {duration(result.missed.reduce((n, m) => n + m.minutes, 0))} do not fit</span>}</p>
          <div className="shares">{per.map(({ c, min }) => <div key={c.id} className={'c-' + c.color}><Course c={c} /><span className="need-bar"><i style={{ width: `${(min / total) * 100}%` }} /></span><small>{duration(min)}</small></div>)}</div>
          <Preview plan={result} w={w} today={today} count={Math.min(result.days, 21)} compact />
        </>}
        <div className="builder-save"><DoBtn kind="primary big" disabled={!v.courses.length} run={save}>{exists ? 'Save plan' : 'Make this plan'}</DoBtn><p className="muted small">{t('study.title')} shows the next 14 days. Later days follow by themselves.</p></div>
      </aside>
    </div>
  );
}
function PickChapters({ x, chapters, w, onChange }) {
  const { data } = useApp();
  const has = (h) => x.chapters.find((y) => y.id === h.id);
  const put = (id, p) => onChange(x.chapters.map((y) => (y.id === id ? { ...y, ...p } : y)));
  const order = (l) => chapters.map((h) => l.find((y) => y.id === h.id)).filter(Boolean);
  return (
    <div className="pc-chapters">
      <div className="row-actions"><button type="button" className="linkish" onClick={() => onChange(chapters.filter((h) => open(data, h)).map((h) => has(h) || { id: h.id, weight: 3, topics: null }))}>All unfinished</button><button type="button" className="linkish" onClick={() => onChange([])}>None</button></div>
      {!x.chapters.length && <p className="muted small">No chapter ticked: the time goes to the course as a whole.</p>}
      {chapters.map((h) => {
        const p = has(h);
        const topics = w.topicsIn(h.id);
        const done = !open(data, h);
        return (
          <div key={h.id} className={cx('pc-chapter', done && 'done')}>
            <div><Check2 checked={!!p} onChange={(on) => onChange(order(on ? [...x.chapters, { id: h.id, weight: 3, topics: null }] : x.chapters.filter((y) => y.id !== h.id)))}>{w.chapterName(h)}{done && <small className="muted"> finished</small>}</Check2>{p && <Weight small value={p.weight} label={h.title} onChange={(weight) => put(h.id, { weight })} />}</div>
            {p && topics.length > 0 && <div className="pc-topics">{topics.map((tp) => { const fin = data.done_topics.includes(tp.id); const on = !p.topics || p.topics.includes(tp.id); return <button type="button" key={tp.id} aria-pressed={on && !fin} disabled={fin} data-tip={fin ? 'Finished' : undefined} onClick={() => { const cur = p.topics || topics.map((z) => z.id); const next = on ? cur.filter((z) => z !== tp.id) : [...cur, tp.id]; if (next.length) put(h.id, { topics: next.length === topics.length ? null : next }); }}>{tp.title}</button>; })}</div>}
          </div>
        );
      })}
    </div>
  );
}
