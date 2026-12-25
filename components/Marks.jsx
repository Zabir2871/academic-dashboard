'use client';
// Marks: attendance, what each part has given so far, and what the final has to bring.
import { useMemo, useState } from 'react';
import { ArrowLeft, Plus, Sparkles } from 'lucide-react';
import { go, store, useApp, useWorld } from './store.jsx';
import { Btn, Course, DoBtn, Empty, EventName, Field, LazyNum, Num, Page, Section, cx } from './ui.jsx';
import { DEFAULT_GRADES, attendance, courseResult, gpa, neediness, num, partOf, round1, scoreOf } from '../shared/marks.js';
import { addDays, niceDate } from '../shared/schedule.js';

/** Every number the Marks page, the dashboard and the course page show, worked out from what is stored. */
export function useMarks() {
  const { data, today, time } = useApp();
  const w = useWorld();
  return useMemo(() => {
    const grades = data.app.grades?.length ? data.app.grades : DEFAULT_GRADES;
    const min = data.app.attendance_min ?? 75;
    const sem = data.semesters.find((s) => s.id === data.me.semester_id);
    const start = sem?.start_date && sem.start_date > addDays(today, -300) ? sem.start_date : addDays(today, -200);
    const classes = w.occ(start, today).filter((o) => o.tag?.kind === 'class' && !o.personal && !o.group_id && !o.cancelled && (o.date < today || (o.end || o.start || '') <= time));
    const list = data.courses.map((c) => {
      const mine = classes.filter((o) => o.course_id === c.id);
      const typed = c.att_held !== null && c.att_held !== undefined;
      const extra = typed ? mine.filter((o) => o.date > (c.att_on || '')) : mine;
      const ticked = extra.filter((o) => w.done(o)).length;
      const held = (typed ? c.att_held : 0) + extra.length;
      const attended = (typed ? c.att_attended || 0 : 0) + ticked;
      const att = { ...attendance({ planned: c.total_classes || 28, held, attended, min }), typed, unsure: !typed && !ticked && held > 0 };
      const parts = w.partsOf(c.id);
      const events = data.items.filter((i) => i.course_id === c.id && !i.owner_id && !i.group_id && i.repeat !== 'weekly' && !i.cancelled && ['exam', 'deadline'].includes(w.tag.get(i.tag_id)?.kind)).sort((a, b) => a.date.localeCompare(b.date)).map((i) => {
        const key = `${i.id}@${i.date}`;
        const r = w.results.get(key);
        return { key, item: i, date: i.date, result: r, title: i.title || w.tag.get(i.tag_id)?.name, ...scoreOf(r, i) };
      });
      const res = courseResult({ parts, events, entered: data.part_marks, expected: c.expect, finalExpected: c.final_expect, att: att.unsure || !held ? null : { held, attended }, grades });
      const target = grades.some((g) => g.letter === c.target) ? c.target : grades[1]?.letter || grades[0].letter;
      const need = neediness(res, target);
      const best = res.needs.find((n) => n.state !== 'impossible') || null;
      return { c, att, parts, events, loose: events.filter((e) => !partOf(e.item, parts)), res, target, need, best, started: res.average !== null, credit: num(c.credit) || 3 };
    });
    const ready = list.filter((x) => x.parts.length && x.started);
    const sgpa = gpa(ready.map((x) => ({ credit: x.credit, point: x.res.grade.point })));
    const p = { credit: num(data.me.prefs.past_credit), point: num(data.me.prefs.past_gpa) };
    const cgpa = sgpa && p.credit && p.point !== null ? gpa([p, { credit: sgpa.credit, point: sgpa.value }]) : null;
    return { list, by: new Map(list.map((x) => [x.c.id, x])), grades, min, sgpa, cgpa, ready };
  }, [data, w, today, time]);
}
const WORDS = { safe: 'Enough already', ok: 'On track', tight: 'Be careful', impossible: 'Cannot be reached' };
/** "Attend 13 of the next 16 classes. You can miss 3." */
export function attendSentence(a, min) {
  if (!a.held) return `You need ${a.need} of ${a.total} classes to sit for the final.`;
  if (a.state === 'safe') return `You have the ${a.need} classes you need to sit for the final. ${a.left ? `${a.left} are left.` : ''}`;
  if (a.state === 'impossible') return `You need ${a.need} of ${a.total}, but only ${a.left} are left, so ${min}% cannot be reached any more. Talk to your instructor.`;
  return `Attend ${a.must} of the next ${a.left} classes to sit for the final. ${a.canMiss ? `You can miss ${a.canMiss}.` : 'You cannot miss any.'}`;
}
/** Opens the plan builder with these courses filled in. */
export function planFor(list, data) {
  store.set('plan.seed', { courses: list.map((x) => ({ id: x.c.id, weight: x.need?.weight || 3 })), name: list.length === 1 ? `More time for ${x1(list[0].c)}` : 'Courses that need me most' });
  go('study/build');
}
const x1 = (c) => c.short || c.code || c.title;

export default function Marks({ id }) {
  const { data, t } = useApp();
  const m = useMarks();
  if (id) { const x = m.by.get(Number(id)); return x ? <OneCourse key={id} x={x} m={m} /> : <Page title={t('marks.title')}><Empty action={<Btn onClick={() => go('marks')}>See all marks</Btn>}>That is not one of your courses this semester.</Empty></Page>; }
  const rank = m.list.filter((x) => x.parts.length && !x.res.finalDone && x.need).sort((a, b) => b.need.pct - a.need.pct);
  return (
    <Page title={t('marks.title')} tip={t('marks.tip')}>
      {!data.courses.length && <Empty>Choose your semester first.</Empty>}
      {!!data.courses.length && !data.parts.length && <p className="hintbar">The SuperUser has not set the course outlines yet. Attendance already works. Grades appear once the outlines are in.</p>}
      <div className="marktop">
        <div><b className="bignum">{m.sgpa ? m.sgpa.value.toFixed(2) : '–'}</b><span>GPA this semester, if it goes on like this{m.sgpa && m.ready.length < m.list.length && <small>From {m.ready.length} of {m.list.length} courses with marks</small>}</span></div>
        <Cgpa m={m} />
      </div>
      <div className="markcards">{m.list.map((x) => <Card key={x.c.id} x={x} m={m} />)}</div>
      {!!rank.length && (
        <Section title={t('marks.needed')} tip={t('marks.needed.tip')} actions={<Btn kind="primary" icon={Sparkles} onClick={() => planFor(rank.slice(0, 3), data)}>{`Plan study for the top ${Math.min(3, rank.length)}`}</Btn>}>
          <ol className="needlist">{rank.map((x) => <li key={x.c.id} className={'c-' + x.c.color}>
            <a href={`#/marks/${x.c.id}`}><Course c={x.c} /> <span className="need-name">{x.c.title}</span></a>
            <span className="need-bar"><i style={{ width: `${Math.min(100, x.need.pct)}%` }} className={x.need.pct > 100 ? 'over' : ''} /></span>
            <span className="need-text">{needText(x)}</span>
            <Btn icon={Plus} onClick={() => planFor([x], data)}>Plan study</Btn>
          </li>)}</ol>
        </Section>
      )}
      <GradeTable grades={m.grades} />
    </Page>
  );
}
function needText(x) {
  const g = x.need.grade;
  if (g.state === 'secured') return `${g.letter} is safe already`;
  if (g.state === 'impossible') return x.best ? `${g.letter} is out of reach. ${x.best.letter} needs ${x.best.need} of ${x.res.finalMarks}` : 'Out of reach. Talk to your instructor.';
  return `${g.need} of ${x.res.finalMarks} in the final for ${g.letter}`;
}
function Card({ x, m }) {
  const { c, att, res } = x;
  return (
    <a className={cx('markcard', 'c-' + c.color)} href={`#/marks/${c.id}`}>
      <header><Course c={c} /><b>{c.title}</b>{x.parts.length > 0 && x.started && <span className="grade" data-tip={`About ${round1(res.total)} of 100 if it goes on like this`}>{res.grade.letter}</span>}</header>
      <div className="att"><span className="attbar"><i className={att.state} style={{ width: `${(att.attended / att.total) * 100}%` }} /><em style={{ left: `${(att.need / att.total) * 100}%` }} /></span><small className={att.state === 'impossible' || att.state === 'tight' ? 'late' : ''}>{att.unsure ? 'No class is ticked yet. Open to type your attendance.' : att.held ? `${att.attended} of ${att.held} classes. ${att.state === 'safe' ? 'Enough for the final.' : att.state === 'impossible' ? `${m.min}% cannot be reached.` : `Attend ${att.must} more, can miss ${att.canMiss}.`}` : `No classes held yet. ${att.need} of ${att.total} are needed.`}</small></div>
      {x.parts.length > 0 ? <p><span><b>{round1(res.earned)}</b> of {round1(res.innerMarks - res.open)} marks so far</span><span className="muted">{x.need && !res.finalDone ? needText(x) : res.finalDone ? `${round1(res.total)} of 100 in total` : ''}</span></p> : <p className="muted">No outline yet</p>}
    </a>
  );
}
function Cgpa({ m }) {
  const { data, act } = useApp();
  const p = data.me.prefs;
  const [open, setOpen] = useState(false);
  const save = (k) => (e) => { const v = e.target.value.trim(); if (v !== (p[k] || '')) act('profile.save', { prefs: { [k]: v } }); };
  return (
    <div>
      <b className="bignum">{m.cgpa ? m.cgpa.value.toFixed(2) : '–'}</b>
      {!open && <span>CGPA with this semester <button type="button" className="linkish" onClick={() => setOpen(true)}>{m.cgpa ? 'Change earlier results' : 'Add earlier results'}</button></span>}
      {open && <span className="cgpa"><Field k="form.marks.past_gpa"><input className="input" inputMode="decimal" defaultValue={p.past_gpa || ''} onBlur={save('past_gpa')} /></Field><Field k="form.marks.past_credit"><input className="input" inputMode="decimal" defaultValue={p.past_credit || ''} onBlur={save('past_credit')} /></Field><Btn onClick={() => setOpen(false)}>Done</Btn></span>}
    </div>
  );
}
export function GradeTable({ grades }) {
  return (
    <Section title="Grading system">
      <div className="tablewrap"><table className="gradetable"><thead><tr><th>Marks</th><th>Grade</th><th>Grade point</th></tr></thead><tbody>{grades.map((g, i) => <tr key={g.letter}><td>{i === 0 ? `${g.min} and above` : g.min === 0 ? `Below ${grades[i - 1].min}` : `${g.min} to below ${grades[i - 1].min}`}</td><td><b>{g.letter}</b></td><td>{g.point.toFixed(2)}</td></tr>)}</tbody></table></div>
    </Section>
  );
}

/** One course on a ruler from 0 to 100, with the grades marked on it. */
function Ruler({ res, grades }) {
  const pct = (n) => `${Math.max(0, Math.min(100, n))}%`;
  const fin = res.finalDone;
  return (
    <div className="ruler" role="img" aria-label={`${round1(res.earned)} marks earned, about ${round1(res.total)} of 100 expected, grade ${res.grade.letter}`}>
      <div className="ruler-bar"><i className="got" style={{ width: pct(res.earned) }} /><i className="open" style={{ width: pct(res.projected - res.earned) }} /><i className={fin ? 'got' : 'fin'} style={{ width: pct(res.finalScore) }} /></div>
      <div className="ruler-marks">{grades.filter((g) => g.min > 0).map((g) => <span key={g.letter} className={res.grade.letter === g.letter ? 'on' : ''} style={{ left: pct(g.min) }}>{g.letter}</span>)}</div>
      <p className="legend"><span className="got">Earned</span>{res.open > 0 && <span className="open">Expected before the final</span>}{!fin && <span className="fin">Expected in the final</span>}</p>
    </div>
  );
}

function OneCourse({ x, m }) {
  const { data, act, t, today } = useApp();
  const w = useWorld();
  const { c, res, att } = x;
  const prefs = (p, now) => act('course.prefs', { course_id: c.id, ...p }, { now: (d) => ({ ...d, courses: d.courses.map((y) => (y.id === c.id ? { ...y, ...(now || p) } : y)) }) });
  const guess = c.expect ?? Math.round(res.guess);
  return (
    <div className={cx('page markpage', 'c-' + c.color)}>
      <header className="course-head"><Btn icon={ArrowLeft} tip="All marks" onClick={() => go('marks')} /><div><small>{t('marks.title')}</small><h1>{c.title}</h1></div><Btn kind="primary" icon={Sparkles} onClick={() => planFor([x], data)}>Plan study</Btn></header>
      {x.parts.length > 0 && <section className="sumline"><p><b className="bignum">{x.started ? res.grade.letter : '–'}</b><span>{x.started ? <>About <b>{round1(res.total)}</b> of 100 if it goes on like this. {res.open > 0 ? `Before the final you will have between ${round1(res.low)} and ${round1(res.high)} of ${res.innerMarks}.` : `You have ${round1(res.earned)} of ${res.innerMarks} before the final.`}</> : 'Type your first marks below and the forecast starts.'}</span></p><Ruler res={res} grades={m.grades} /></section>}
      <div className="desk marksdesk">
        <div>
          <Section title="Marks so far" tip="Type what you got after each evaluation. A part can also be typed in as one total.">
            {!x.parts.length && <><Empty>The SuperUser has not set the outline of this course yet. You can already write down what you get.</Empty><div className="evlist">{x.events.map((e) => <EventRow key={e.key} e={e} w={w} />)}</div></>}
            {[...res.rows, ...res.finalRows].map((r) => <PartBlock key={r.part.id} r={r} w={w} att={att} />)}
            {x.parts.length > 0 && !!x.loose.length && <details className="more"><summary>{x.loose.length} without a part in the outline</summary><div className="evlist">{x.loose.map((e) => <EventRow key={e.key} e={e} w={w} />)}</div></details>}
          </Section>
        </div>
        <aside>
          <Section title="Attendance">
            <div className="att big"><span className="attbar"><i className={att.state} style={{ width: `${(att.attended / att.total) * 100}%` }} /><em style={{ left: `${(att.need / att.total) * 100}%` }}>{m.min}%</em></span></div>
            <p className={att.state === 'impossible' ? 'late' : ''}><b>{att.held && !att.unsure ? WORDS[att.state] : 'Attendance'}.</b> {attendSentence(att, m.min)}</p>
            {att.unsure && <p className="warn">{att.held} classes have taken place, and none is ticked as attended. Tick them under <a href="#/classes">{t('classes.title')}</a>, or type the numbers here.</p>}
            <AttendForm key={`${att.held}/${att.attended}`} att={att} save={(held, attended) => prefs({ att_held: held, att_attended: attended, att_on: today })} />
            {att.typed ? <p className="muted small">Typed in on {niceDate(c.att_on)}. Classes after that day are added from your ticks. <button type="button" className="linkish" onClick={() => prefs({ att_held: null }, { att_held: null, att_attended: null, att_on: null })}>Count only my ticks</button></p> : <p className="muted small">Counted from the classes you ticked in the routine.</p>}
          </Section>
          {x.parts.length > 0 && !res.finalDone && <Section title="Needed in the final">
            {res.open > 0 && <div className="expect"><Field k="form.marks.expect" group><LazyNum label="Expected percent" value={guess} min={0} max={100} step={5} onChange={(v) => prefs({ expect: v })} unit="%" /></Field>{c.expect !== null && c.expect !== undefined && <button type="button" className="linkish" onClick={() => prefs({ expect: null })}>Use my average</button>}</div>}
            <table className="needtable"><thead><tr><th>Grade</th><th>In the final, out of {res.finalMarks}</th></tr></thead><tbody>{res.needs.map((g) => <tr key={g.letter} className={cx(g.state, g.letter === x.target && 'aim')}><td><button type="button" aria-pressed={g.letter === x.target} data-tip={`Aim for ${g.letter}`} onClick={() => prefs({ target: g.letter })}>{g.letter}</button></td><td>{g.state === 'secured' ? 'Safe already' : g.state === 'impossible' ? 'Not possible any more' : <><b>{g.need}</b> <span className="muted">{g.pct}%</span></>}</td></tr>)}</tbody></table>
            <p className="muted small">Tap a grade to aim for it. You aim for {x.target}.</p>
          </Section>}
          {x.parts.length > 0 && <Section title="Expected in the final"><LazyNum label="Expected percent in the final" value={c.final_expect ?? guess} min={0} max={100} step={5} onChange={(v) => prefs({ final_expect: v })} unit="%" /></Section>}
        </aside>
      </div>
      <GradeTable grades={m.grades} />
    </div>
  );
}
function AttendForm({ att, save }) {
  const [held, setHeld] = useState(att.held);
  const [went, setWent] = useState(att.attended);
  const wrong = Number(went) > Number(held);
  const dirty = held !== '' && went !== '' && (held !== att.held || went !== att.attended);
  return (
    <>
      <div className="rule-set"><Field k="form.marks.held" group><Num label="Classes held so far" value={held} min={0} max={200} onChange={setHeld} /></Field><Field k="form.marks.attended" group><Num label="Classes I attended" value={went} min={0} max={200} onChange={setWent} /></Field></div>
      {wrong && <p className="late small">You cannot have attended more classes than were held.</p>}
      {dirty && !wrong && <DoBtn kind="primary" run={() => save(held, went)}>Save attendance</DoBtn>}
    </>
  );
}
export const ruleText = (p) => (p.keep ? `Best ${p.keep}${p.planned ? ` of ${p.planned}` : ''} count${p.keep === 1 ? 's' : ''}` : '');
function PartBlock({ r, w, att }) {
  const { act, data } = useApp();
  const p = r.part;
  const typed = data.part_marks[p.id];
  const [own, setOwn] = useState(typed !== undefined);
  const [v, set] = useState(typed ?? '');
  const save = async () => { const n = String(v).trim() === '' ? null : num(v); if (n === (typed ?? null)) return; const res = await act('part.mark', { part_id: p.id, obtained: n }); if (!res) set(typed ?? ''); };
  return (
    <section className="part-block">
      <header><b>{p.name}</b>{p.keep && <span className="state green">{ruleText(p)}</span>}<span className="part-sum">{r.known ? <><b>{round1(r.earned)}</b> of {round1(p.marks)}</> : <span className="muted">out of {round1(p.marks)}</span>}</span></header>
      {p.kind === 'attendance' && !own && <p className="muted small">{att.held && !att.unsure ? `${att.attended} of ${att.held} classes attended gives about ${round1(r.earned)}.` : 'Worked out from your attendance.'}</p>}
      {p.kind !== 'attendance' && !own && <div className="evlist">{r.events.map((e) => <EventRow key={e.key} e={e} w={w} dropped={r.dropped.has(e.key)} />)}{!r.events.length && <p className="muted small">Nothing in the routine for this part yet.</p>}</div>}
      {r.have > 0 && r.have < r.wanted && !own && <p className="muted small">{r.have} of {r.wanted} counted. The rest is still open.</p>}
      {own ? <div className="own"><label className="inline">Total for this part <input className="input tiny" inputMode="decimal" value={v} aria-label={`Total for ${p.name}`} onChange={(e) => set(e.target.value)} onBlur={save} /> <span className="muted">out of {round1(p.marks)}</span></label><button type="button" className="linkish" onClick={() => { setOwn(false); set(''); if (typed !== undefined) act('part.mark', { part_id: p.id, obtained: null }); }}>Work it out from single marks</button></div>
        : <button type="button" className="linkish" onClick={() => setOwn(true)}>Type the total instead</button>}
    </section>
  );
}
function EventRow({ e, w, dropped }) {
  const { act, today } = useApp();
  const [got, setGot] = useState(e.result?.marks || '');
  const [of, setOf] = useState(String(e.total ?? ''));
  const i = e.item;
  const save = () => {
    if (got === (e.result?.marks || '') && of === String(e.total ?? '')) return;
    const row = { item_id: i.id, date: e.date, marks: got.trim(), out_of: num(of) === num(i.marks) ? '' : of.trim(), done: got.trim() ? true : !!e.result?.done };
    act('result.save', row, { now: (d) => ({ ...d, results: [...d.results.filter((r) => !(r.item_id === i.id && r.date === e.date)), row] }) });
  };
  const too = num(got) !== null && num(of) !== null && num(got) > num(of);
  return (
    <div className={cx('evrow', dropped && 'dropped')}>
      <a href={`#/item/${i.id}/${e.date}`}><EventName o={{ ...i, item: i, tag: w.tag.get(i.tag_id) }} w={w} /> <small>{niceDate(e.date)}{dropped && ', dropped'}{!i.best_count && ', always counts'}</small></a>
      <span className="score"><input className="input tiny" inputMode="decimal" value={got} aria-invalid={too || undefined} aria-label={`Marks for ${e.title}`} placeholder={e.date > today ? '' : 'Marks'} onChange={(x) => setGot(x.target.value)} onBlur={() => !too && save()} /><span>of</span><input className="input tiny" inputMode="decimal" value={of} aria-label={`Total marks of ${e.title}`} onChange={(x) => setOf(x.target.value)} onBlur={() => !too && save()} /></span>
      {too && <small className="late">More than the total</small>}{num(got) !== null && num(of) === null && <small className="late">Add the total marks</small>}
    </div>
  );
}

/** One line on the dashboard: the grade each course is heading for. */
export function MarkStrip() {
  const { data, t } = useApp();
  const m = useMarks();
  if (!data.parts.length) return null;
  return <a className="markstrip" href="#/marks" aria-label={`${t('marks.title')}: ${m.list.map((x) => `${x1(x.c)} ${x.started ? x.res.grade.letter : 'no marks yet'}`).join(', ')}`}><b>{t('marks.title')}</b>{m.list.map((x) => <span key={x.c.id} className={cx('c-' + x.c.color, !x.att.unsure && (x.att.state === 'tight' || x.att.state === 'impossible') && 'risk')} data-tip={x.att.unsure || !x.att.held ? undefined : attendSentence(x.att, m.min)}><small>{x1(x.c)}</small><b>{x.started ? x.res.grade.letter : '–'}</b></span>)}</a>;
}

