'use client';
// The course outline: which parts make up the 100 marks, and which of them are best counted.
import { useState } from 'react';
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { crMode, useApp } from './store.jsx';
import { Btn, Check2, Dialog, DoBtn, Empty, Field, Input, Num, Section, Select, Tag, cx } from './ui.jsx';
import { SAMPLE_OUTLINE, num, round1 } from '../shared/marks.js';
import { ruleText } from './Marks.jsx';

const FROM = { marks: 'Exams and work', attendance: 'Attendance', final: 'Final exam' };
const total = (l) => round1(l.reduce((n, p) => n + (num(p.marks) || 0), 0));

export function Outline({ c, w, reload, mine }) {
  const { data } = useApp();
  const [edit, setEdit] = useState(false);
  const parts = w.partsOf(c.id);
  const inner = parts.filter((p) => p.kind !== 'final');
  const finals = parts.filter((p) => p.kind === 'final');
  const boss = data.me.role === 'super' && crMode(data.me);
  const rules = parts.filter((p) => p.keep);
  const tag = (id) => data.tags.find((x) => x.id === id);
  const row = (p) => <tr key={p.id}><td><b>{p.name}</b>{p.keep && <span className="state green">{ruleText(p)}</span>}</td><td className="numcell">{round1(p.marks)}</td><td>{p.kind === 'attendance' ? `Classes attended, of ${c.total_classes}` : p.tag_ids.map(tag).filter(Boolean).map((x) => <Tag key={x.id} tag={x} />)}</td></tr>;
  return (
    <div className="outline">
      <div className="bar">{boss && <Btn icon={Pencil} kind="primary" onClick={() => setEdit(true)}>{parts.length ? 'Edit outline' : 'Set the outline'}</Btn>}{mine && !!parts.length && <a className="btn" href={`#/marks/${c.id}`}>See my marks</a>}</div>
      {!parts.length && <Empty>{boss ? 'No outline yet. Set what the marks are made of, and every student sees what they still need.' : 'The SuperUser has not set the outline of this course yet.'}</Empty>}
      {!!parts.length && <>
        <div className="outbar" role="img" aria-label={parts.map((p) => `${p.name} ${p.marks}`).join(', ')}>{parts.map((p) => <span key={p.id} className={p.kind} style={{ flexGrow: p.marks }}><b>{round1(p.marks)}</b><small>{p.name}</small></span>)}</div>
        <div className="tablewrap"><table><thead><tr><th>Before the final</th><th className="numcell">Marks</th><th>Comes from</th></tr></thead><tbody>{inner.map(row)}<tr className="sum"><td>Together</td><td className="numcell"><b>{total(inner)}</b></td><td>{total(inner) !== data.app.internal_marks && <span className="late">Usually {data.app.internal_marks}</span>}</td></tr></tbody>{!!finals.length && <><thead><tr><th>Final</th><th /><th /></tr></thead><tbody>{finals.map(row)}</tbody></>}</table></div>
        <Section title="Best count rules" tip="Only the best results count, and the worst are dropped. In the routine, a single exam can be set to always count.">
          {rules.length ? <ul className="plain rulesline">{rules.map((p) => <li key={p.id}><b>{p.name}.</b> The best {p.keep}{p.planned ? ` of ${p.planned}` : ''} {p.keep === 1 ? 'counts' : 'count'}{p.planned ? `, the worst ${p.planned - p.keep === 1 ? 'one is' : `${p.planned - p.keep} are`} dropped` : ', all others are dropped'}.</li>)}</ul> : <p className="muted">None. Every exam counts.</p>}
        </Section>
        <p className="muted small">Each exam weighs as much as its own marks. A 20-mark test counts twice as much as a 10-mark test in the same part.</p>
      </>}
      {edit && <OutlineDialog c={c} parts={parts} siblings={w.src.courses} onClose={() => setEdit(false)} onSaved={async () => { setEdit(false); await reload?.(); }} />}
    </div>
  );
}

let n = 0;
const key = () => `k${++n}`;
export function OutlineDialog({ c, parts, siblings = [], onClose, onSaved }) {
  const { data, act } = useApp();
  const tags = data.tags.filter((x) => !x.owner_id && (x.kind === 'exam' || x.kind === 'deadline'));
  const [rows, setRows] = useState(() => parts.map((p) => ({ ...p, key: key() })));
  const [classes, setClasses] = useState(c.total_classes || 28);
  const [copy, setCopy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, p) => { setError(''); setRows(rows.map((r) => (r.key === k ? { ...r, ...p } : r))); };
  const inner = total(rows.filter((r) => r.kind !== 'final'));
  const all = total(rows);
  const want = data.app.internal_marks;
  const usual = () => setRows(SAMPLE_OUTLINE.map(({ tags: names, ...p }) => ({ keep: null, planned: null, ...p, key: key(), tag_ids: names.map((x) => tags.find((g) => g.name === x)?.id).filter(Boolean) })));
  const others = siblings.filter((x) => x.id !== c.id);
  const save = async () => {
    const r = await act('outline.save', { course_id: c.id, total_classes: classes, parts: rows }, { silent: true, ok: 'Outline saved' });
    if (r?.error) { setError(r.error); return; }
    if (!r) return;
    if (copy) await act('outline.copy', { course_id: c.id, to: others.map((x) => x.id) }, { ok: 'Outline saved, also for the courses without one' });
    onSaved();
  };
  return (
    <Dialog wide title={`Outline of ${c.title}`} onClose={onClose} foot={<><span className="foot-left"><b className={inner === want ? '' : 'late'}>{inner} of {want}</b> before the final, {all} in total</span><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={save}>Save outline</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      {!rows.length && <div className="pitch"><p>Start from the usual split, {SAMPLE_OUTLINE.map((x) => `${x.name.toLowerCase()} ${x.marks}`).join(', ')}, and change what is different.</p><div className="row-actions"><Btn kind="primary" onClick={usual}>Start from the usual split</Btn></div></div>}
      {rows.map((r) => (
        <section key={r.key} className="outrow">
          <div className="outrow-top"><Field k="form.outline.name"><Input value={r.name} onChange={(name) => set(r.key, { name })} maxLength={60} /></Field><Field k="form.outline.marks"><Input inputMode="decimal" value={r.marks} onChange={(marks) => set(r.key, { marks })} /></Field><Field k="form.outline.kind"><Select value={r.kind} onChange={(kind) => set(r.key, { kind })} options={Object.entries(FROM)} /></Field><Btn icon={Trash2} tip="Remove this part" onClick={() => setRows(rows.filter((x) => x.key !== r.key))} /></div>
          {r.kind !== 'attendance' && <Field k="form.outline.tag_ids" group><div className="tagpick">{tags.map((x) => { const used = rows.find((y) => y.key !== r.key && (y.tag_ids || []).includes(x.id)); const on = (r.tag_ids || []).includes(x.id); return <button type="button" key={x.id} className={cx('tag', 'c-' + x.color)} aria-pressed={on} disabled={!!used} data-tip={used ? `Already counts towards ${used.name || 'another part'}` : undefined} onClick={() => set(r.key, { tag_ids: on ? r.tag_ids.filter((y) => y !== x.id) : [...(r.tag_ids || []), x.id] })}>{x.name}</button>; })}</div></Field>}
          {r.kind === 'marks' && <div className="keep"><Check2 checked={!!r.keep} onChange={(on) => set(r.key, on ? { keep: 2, planned: 3 } : { keep: null, planned: null })}>Only the best ones count</Check2>{!!r.keep && <span className="sentence">Best <Num label="How many count" value={r.keep} min={1} max={19} onChange={(keep) => set(r.key, { keep, planned: Math.max(r.planned || 0, (Number(keep) || 1) + 1) })} /> of <Num label="How many are held" value={r.planned || 0} min={(Number(r.keep) || 1) + 1} max={20} onChange={(planned) => set(r.key, { planned })} /></span>}</div>}
        </section>
      ))}
      <div className="row-actions"><Btn icon={Plus} onClick={() => setRows([...rows, { key: key(), name: '', marks: '', kind: 'marks', tag_ids: [], keep: null, planned: null }])}>Add a part</Btn></div>
      <Field k="form.outline.total_classes" group><Num label="Classes in the semester" value={classes} min={1} max={200} onChange={setClasses} unit="classes" /></Field>
      {!!others.length && <p className="copyline"><Check2 checked={copy} onChange={setCopy}><Copy size={14} aria-hidden /> Use the same outline for every course of this semester that has none yet</Check2></p>}
    </Dialog>
  );
}
