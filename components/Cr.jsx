'use client';
// CR dashboard. The SuperUser opens the same screen for any semester.
import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Megaphone, Plus, Trash2 } from 'lucide-react';
import { rpc, useApp, useWorld } from './store.jsx';
import { Area, Btn, Dialog, DoBtn, Empty, Field, Input, Page, Section, Select, Tabs, cx, useAsk } from './ui.jsx';
import { DAYS, addDays, niceDate, overlaps, startOfWeek, toMin, toTime } from '../shared/schedule.js';
import { Agenda, Board, WeekGrid } from './Routine.jsx';
import { ItemDialog, ItemForm, TopicRow } from './Item.jsx';
import { CoursePage } from './Courses.jsx';

export function useManage(semId) {
  const { say } = useApp();
  const [m, set] = useState(null);
  const load = useCallback(async () => { if (!semId) return; try { set((await rpc('manage.load', { semester_id: semId })).result.manage); } catch (e) { say(e.message, true); } }, [semId, say]);
  useEffect(() => { set(null); load(); }, [load]);
  return [m, load];
}

export default function Cr({ tab = 'today' }) {
  const { data, t } = useApp();
  const mine = data.me.role === 'super' ? data.semesters : data.semesters.filter((s) => data.me.cr_semesters.includes(s.id));
  const [sem, setSem] = useState((mine.find((s) => s.id === data.me.semester_id) || mine[0])?.id);
  const [m, reload] = useManage(sem);
  return (
    <Page title={t('cr.title')} tip={t('cr.tip')} actions={mine.length > 1 ? <Select aria-label="Semester" value={sem} onChange={setSem} options={mine.map((s) => [s.id, s.title])} /> : <span className="muted">{mine[0]?.title}</span>}>
      {m && m.semester_id === sem ? <Desk key={sem} m={m} reload={reload} tab={tab} /> : <p className="muted">Loading the routine</p>}
    </Page>
  );
}

function Desk({ m, reload, tab }) {
  const { data, act, today, t } = useApp();
  const w = useWorld(m);
  const [open, setOpen] = useState(null);
  const [add, setAdd] = useState(null);
  const [notice, setNotice] = useState(false);
  const [course, setCourse] = useState(null);
  const saved = async () => { setAdd(null); await reload(); };
  const past = w.occ(addDays(today, -14), today).filter((o) => o.tag?.kind === 'class' && !o.cancelled && !w.logs.get(o.key)).reverse();
  const tabs = [['today', 'Overview'], ['week', 'Weekly routine'], ['exams', 'Exams and deadlines'], ['courses', 'Syllabus and books'], ['topics', 'Topics taught', past.length], ['off', 'Days off']];
  const set = (v) => { location.hash = `#/cr/${v}`; };
  const quick = (name) => { const g = data.tags.find((x) => !x.owner_id && x.name === name); if (g) setAdd({ preset: { tag_id: g.id, repeat: 'once' } }); };
  if (course) return <CoursePage id={course} src={m} reload={reload} onBack={() => setCourse(null)} />;
  return (
    <>
      <div className="desk-actions">
        <Btn kind="primary" icon={Plus} onClick={() => setAdd({})}>Add to routine</Btn>
        {data.tags.filter((x) => !x.owner_id && (x.kind === 'exam' || x.kind === 'deadline')).slice(0, 6).map((g) => <button type="button" key={g.id} className={cx('tag big', 'c-' + g.color)} onClick={() => quick(g.name)}><Plus size={13} aria-hidden />{g.name}</button>)}
        <Btn icon={Megaphone} onClick={() => setNotice(true)}>Send a notice</Btn>
      </div>
      <Tabs value={tab} onChange={set} options={tabs} label="CR dashboard sections" />
      {tab === 'today' && <Overview m={m} w={w} onOpen={setOpen} past={past} onTopics={() => set('topics')} />}
      {tab === 'week' && <Fixed m={m} w={w} onOpen={setOpen} onSlot={(weekday, start) => setAdd({ preset: { repeat: 'weekly', weekdays: [weekday], start_time: start, end_time: toTime(Math.min(1439, toMin(start) + 90)) } })} />}
      {tab === 'exams' && <Board w={w} onOpen={setOpen} />}
      {tab === 'courses' && <div className="courses">{!m.courses.length && <Empty>The SuperUser has not added courses to this semester yet.</Empty>}{m.courses.map((c) => { const ch = m.chapters.filter((x) => x.course_id === c.id).length; const b = m.books.filter((x) => x.course_id === c.id).length; return <button type="button" key={c.id} className={cx('course', 'c-' + c.color)} onClick={() => setCourse(c.id)}><span className="spine"><b>{w.short(c)}</b></span><span className="course-body"><small>{c.code}</small><b>{c.title}</b><span className="muted">{c.instructor || 'Instructor not added'}</span><span className="course-facts"><span className={ch ? '' : 'hot'}>{ch ? `${ch} chapters` : 'No syllabus'}</span><span className={b ? '' : 'hot'}>{b ? `${b} ${b === 1 ? 'book' : 'books'}` : 'No books'}</span></span></span></button>; })}</div>}
      {tab === 'topics' && <Topics w={w} list={past} act={act} reload={reload} />}
      {tab === 'off' && <Off m={m} act={act} reload={reload} />}
      {open && <ItemDialog id={open.item_id} date={open.orig_date} src={m} reload={reload} onClose={() => setOpen(null)} />}
      {add && <ItemForm semesterId={m.semester_id} src={m} date={add.date} preset={add.preset} onClose={() => setAdd(null)} onSaved={saved} />}
      {notice && <Notice m={m} onClose={() => setNotice(false)} />}
    </>
  );
}

function Overview({ m, w, onOpen, past, onTopics }) {
  const { today } = useApp();
  const soon = w.occ(today, addDays(today, 13)).filter((o) => !o.cancelled);
  const clashes = [];
  const core = (o) => !o.course || o.course.kind === 'core';
  soon.forEach((a, i) => soon.slice(i + 1).forEach((b) => { if (a.date === b.date && (core(a) || core(b) || a.course_id === b.course_id || (a.room && a.room === b.room)) && overlaps(a, b) && !clashes.some(([x, y]) => x.item_id === a.item_id && y.item_id === b.item_id)) clashes.push([a, b]); }));
  const noClass = m.courses.filter((c) => !m.items.some((i) => i.course_id === c.id && i.repeat === 'weekly' && (!i.until_date || i.until_date >= today)));
  const noCh = m.courses.filter((c) => !m.chapters.some((x) => x.course_id === c.id));
  const todo = [
    ...clashes.map(([a, b]) => ({ k: `${a.key}${b.key}`, bad: true, text: `${w.name(a)} and ${w.name(b)} are at the same time on ${niceDate(a.date)}`, go: () => onOpen(b) })),
    ...(noClass.length ? [{ k: 'nc', text: `No weekly class yet for ${noClass.map((c) => w.short(c)).join(', ')}` }] : []),
    ...(noCh.length ? [{ k: 'ns', text: `No syllabus yet for ${noCh.map((c) => w.short(c)).join(', ')}` }] : []),
    ...(past.length ? [{ k: 'tp', text: `${past.length} ${past.length === 1 ? 'class has' : 'classes have'} no topic written in the last 14 days`, go: onTopics }] : []),
  ];
  return (
    <div className="desk">
      <div><Section title="Next 7 days" tip="Open a class to move or cancel it for that day."><Agenda w={w} from={today} to={addDays(today, 6)} onOpen={onOpen} /></Section></div>
      <aside>
        <Section title="Needs attention">{todo.length ? <ul className="attention">{todo.map((x) => <li key={x.k} className={x.bad ? 'bad' : ''}>{x.go ? <button type="button" className="linkish" onClick={x.go}>{x.text}</button> : x.text}</li>)}</ul> : <Empty>All in order. No clashes, and nothing is missing.</Empty>}</Section>
        <Section title="Exams and deadlines, 14 days"><div className="list">{soon.filter(w.isTask).map((o) => <button type="button" key={o.key} className="up" onClick={() => onOpen(o)}><span className="up-body"><span>{w.name(o)}</span><small>{niceDate(o.date)}, {w.clock(o.start) || 'any time'}</small></span></button>)}{!soon.some(w.isTask) && <Empty>None are set.</Empty>}</div></Section>
        <p className="muted small">{m.students} {m.students === 1 ? 'person sees' : 'people see'} this routine.</p>
      </aside>
    </div>
  );
}

/** The fixed weekly timetable, or any single week with its changes. */
function Fixed({ m, w, onOpen, onSlot }) {
  const { data, today } = useApp();
  const [week, setWeek] = useState(startOfWeek(today, data.app.week_start));
  const [day, setDay] = useState(today);
  const [only, setOnly] = useState(null);
  const list = w.occ(week, addDays(week, 6)).filter((o) => !only || o.course_id === only);
  const move = (n) => { setWeek(addDays(week, 7 * n)); setDay(addDays(day, 7 * n)); };
  return (
    <>
      <div className="bar"><div className="stepper"><Btn icon={ChevronLeft} tip="Week before" onClick={() => move(-1)} /><span>{niceDate(week, { weekday: false })} to {niceDate(addDays(week, 6), { weekday: false })}</span><Btn icon={ChevronRight} tip="Week after" onClick={() => move(1)} /></div><Select aria-label="Course" value={only} onChange={setOnly} empty="All courses" options={m.courses.map((c) => [c.id, c.title])} /></div>
      <WeekGrid w={w} week={week} list={list} day={day} setDay={setDay} onOpen={onOpen} onSlot={(d, s) => onSlot(new Date(d + 'T00:00:00Z').getUTCDay(), s)} />
    </>
  );
}
function Topics({ w, list, act, reload }) {
  if (!list.length) return <Empty>Every class in the last 14 days has a topic.</Empty>;
  return <div className="topics">{list.slice(0, 20).map((o) => <section key={o.key}><h3>{w.name(o, true)} <span className="muted">{niceDate(o.date)}, {w.clock(o.start)}</span></h3><TopicRow o={o} w={w} edit save={async (p) => { if (await act('log.save', { item_id: o.item_id, date: o.orig_date, ...p }, { ok: 'Topic saved' })) await reload(); }} /></section>)}</div>;
}
function Off({ m, act, reload }) {
  const [v, set] = useState({ title: '', from_date: '', until_date: '' });
  const [ask, setAsk] = useAsk();
  const { data } = useApp();
  return (
    <div className="narrow">
      <div className="form">
        <Field k="form.holiday.title" wide><Input value={v.title} onChange={(title) => set({ ...v, title })} /></Field>
        <Field k="form.holiday.from_date"><Input type="date" value={v.from_date} onChange={(from_date) => set({ ...v, from_date })} /></Field>
        <Field k="form.holiday.until_date"><Input type="date" value={v.until_date} onChange={(until_date) => set({ ...v, until_date })} /></Field>
      </div>
      <DoBtn kind="primary" icon={Plus} run={async () => { if (await act('holiday.save', { ...v, semester_id: m.semester_id }, { ok: 'Days off added' })) { set({ title: '', from_date: '', until_date: '' }); await reload(); } }}>Add days off</DoBtn>
      <ul className="offs">{m.holidays.map((h) => <li key={h.id}><b>{h.title}</b><span>{niceDate(h.from_date, { year: true })}{h.until_date && h.until_date !== h.from_date && ` to ${niceDate(h.until_date, { year: true })}`}{h.semester_id === null && ', whole university'}</span>{(h.semester_id !== null || data.me.role === 'super') && <Btn icon={Trash2} tip="Delete" onClick={() => setAsk({ title: `Delete ${h.title}?`, body: 'The weekly classes come back on those days.', yes: 'Delete', onYes: async () => { await act('holiday.delete', { id: h.id }); await reload(); } })} />}</li>)}</ul>
      {ask}
    </div>
  );
}
function Notice({ m, onClose }) {
  const { act, say } = useApp();
  const [v, set] = useState({ title: '', body: '', course_id: null });
  return (
    <Dialog title="Send a notice" onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" icon={Megaphone} run={async () => { const r = await act('notice.send', { ...v, semester_id: m.semester_id }); if (r) { say(`Sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}`); onClose(); } }}>Send notice</DoBtn></>}>
      <div className="form">
        <Field k="form.notice.title" wide need><Input value={v.title} onChange={(title) => set({ ...v, title })} maxLength={120} /></Field>
        <Field k="form.notice.body" wide><Area value={v.body} onChange={(body) => set({ ...v, body })} /></Field>
        <Field k="form.notice.course_id" wide><Select empty value={v.course_id} onChange={(course_id) => set({ ...v, course_id })} options={m.courses.map((c) => [c.id, `Only ${c.title}`])} /></Field>
      </div>
    </Dialog>
  );
}
export { DAYS };
