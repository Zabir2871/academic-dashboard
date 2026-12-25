'use client';
import { useState } from 'react';
import { ArrowLeft, BookOpen, ExternalLink, Pencil, Plus, Trash2, ChevronUp, ChevronDown } from 'lucide-react';
import { canManage, go, rpc, useApp, useManage, useWorld } from './store.jsx';
import { Area, Btn, Check2, CustomFields, CustomValues, Dialog, DoBtn, Empty, Ext, Field, Help, Input, DoneBox, Page, Prop, Seg, Select, Tabs, cx, useAsk } from './ui.jsx';
import { DAYS, addDays, niceDate, weekdayOf } from '../shared/schedule.js';
import { STUDY_TYPES } from '../shared/planner.js';
import { Board } from './Routine.jsx';
import { Files } from './Files.jsx';

const ROLE = { core: 'Core', major: 'Major', minor: 'Minor' };
const mastery = (list, prog) => (list.length ? Math.round(list.reduce((n, c) => n + (prog[c.id] || 0), 0) / list.length) : null);

export default function Courses() {
  const { data, t, today } = useApp();
  const w = useWorld();
  const sems = data.semesters.filter((s) => canManage(data.me, s.id));
  const [sem, setSem] = useState(null); // null: the courses I take
  const soon = w.occ(today, addDays(today, 60)).filter((o) => !o.cancelled);
  return (
    <Page title={t('courses.title')} tip={t('courses.tip')} actions={<>{!!sems.length && <Select aria-label="Whose courses" value={sem} onChange={setSem} empty="My courses" options={sems.map((s) => [s.id, `${s.title}, all courses`])} />}<Btn onClick={() => go('classes')}>{t('classes.title')}</Btn></>}>
      {sem !== null ? <SemesterCourses key={sem} id={sem} /> : <>
      {!data.courses.length && <Empty>{data.me.semester_id ? 'The SuperUser has not added courses to this semester yet.' : 'Choose your semester first.'}</Empty>}
      <div className="courses">
        {data.courses.map((c) => {
          const m = mastery(data.chapters.filter((x) => x.course_id === c.id), data.progress);
          const next = soon.find((o) => o.course_id === c.id && w.isTask(o));
          const cls = soon.find((o) => o.course_id === c.id && o.tag?.kind === 'class');
          return (
            <a key={c.id} className={cx('course', 'c-' + c.color)} href={`#/course/${c.id}`}>
              <span className="spine"><b>{w.short(c)}</b></span>
              <span className="course-body">
                <small>{[c.code, ROLE[c.my_role]].filter(Boolean).join(', ')}</small>
                <b>{c.title}</b>
                <span className="muted">{c.instructor || 'Instructor not added'}</span>
                <span className="course-facts">{cls && <span>Next class {niceDate(cls.date)}, {w.clock(cls.start)}</span>}{next && <span className="hot">{next.title || next.tag.name} on {niceDate(next.date)}</span>}</span>
                {m !== null && <span className="meter" data-tip={`You marked ${m}% of the syllabus as studied`}><i style={{ width: m + '%' }} /></span>}
              </span>
            </a>
          );
        })}
      </div>
      </>}
    </Page>
  );
}
/** Every course of a semester, for its CR and the SuperUser. */
function SemesterCourses({ id }) {
  const [m, reload] = useManage(id);
  const [open, setOpen] = useState(null);
  if (!m) return <p className="muted">Loading</p>;
  if (open) return <CoursePage id={open} src={m} reload={reload} onBack={() => setOpen(null)} />;
  if (!m.courses.length) return <Empty>No courses in this semester yet.</Empty>;
  return <div className="courses">{m.courses.map((c) => <button type="button" key={c.id} className={cx('course', 'c-' + c.color)} onClick={() => setOpen(c.id)}><span className="spine"><b>{c.short || c.code || c.title}</b></span><span className="course-body"><small>{[c.code, c.kind === 'core' ? 'Core' : 'Major or minor'].filter(Boolean).join(', ')}</small><b>{c.title}</b><span className="muted">{c.instructor || 'Instructor not added'}</span></span></button>)}</div>;
}

export function CoursePage({ id, tab = 'about', src, reload, onBack }) {
  const { data, t, today } = useApp();
  const w = useWorld(src);
  const [local, setLocal] = useState(tab);
  const c = w.course.get(Number(id));
  if (!c) return <Page title="Course not found"><Empty action={<Btn onClick={() => go('courses')}>See my courses</Btn>}>It is not one of your courses this semester.</Empty></Page>;
  const manage = canManage(data.me, c.semester_id);
  const cur = src ? local : tab;
  const set = (v) => (src ? setLocal(v) : go(`course/${c.id}/${v}`));
  const slots = w.src.items.filter((i) => i.course_id === c.id && i.repeat === 'weekly' && !i.owner_id && (!i.until_date || i.until_date >= today)).sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  const chapters = w.src.chapters.filter((x) => x.course_id === c.id);
  const books = w.src.books.filter((x) => x.course_id === c.id);
  return (
    <div className={cx('page', 'c-' + c.color)}>
      <header className="course-head">
        <Btn icon={ArrowLeft} tip="Back" onClick={() => (onBack ? onBack() : go('courses'))} />
        <div><small>{[c.code, c.my_role && ROLE[c.my_role], c.credit && `${c.credit} credit`].filter(Boolean).join(', ')}</small><h1>{c.title}</h1></div>
        {/^https?:/.test(c.link) && <a className="btn" href={c.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden />{t('form.course.link.label')}</a>}
      </header>
      <Tabs value={cur} onChange={set} label="Course sections" options={[['about', 'About'], ['syllabus', 'Syllabus', chapters.length], ['books', 'Books', books.length], ['exams', 'Exams'], ...(src ? [] : [['files', 'Files', data.files.filter((f) => f.course_id === c.id).length], ['classes', 'Past classes']])]} />
      {cur === 'about' && <About c={c} slots={slots} w={w} manage={manage} reload={reload} />}
      {cur === 'syllabus' && <Syllabus c={c} list={chapters} manage={manage} own={!src} reload={reload} />}
      {cur === 'books' && <Books c={c} list={books} manage={manage} reload={reload} />}
      {cur === 'exams' && <Board w={w} courseId={c.id} />}
      {cur === 'files' && <Files courseId={c.id} />}
      {cur === 'classes' && <ClassLog w={w} courseId={c.id} />}
    </div>
  );
}

function About({ c, slots, w, manage, reload }) {
  const { t, today, act } = useApp();
  const past = w.src.results ? w.occ(addDays(today, -200), today).filter((o) => o.course_id === c.id && o.tag?.kind === 'class' && !o.cancelled) : [];
  const went = past.filter((o) => w.done(o)).length;
  const [edit, setEdit] = useState(false);
  const L = (k) => t(`form.course.${k}.label`);
  return (
    <div className="about">
      <dl className="props">
        <Prop label={L('instructor')}>{c.instructor || <span className="muted">Not added yet</span>}</Prop>
        <Prop label={L('instructor_contact')}>{c.instructor_contact && <span className="pre">{c.instructor_contact}</span>}</Prop>
        <Prop label="Weekly classes">{slots.length ? <ul className="plain">{slots.map((s) => <li key={s.id}>{DAYS[s.weekday]}, {w.span(s.start_time, s.end_time)}{s.room && `, ${s.room}`}</li>)}</ul> : <span className="muted">Not in the routine yet</span>}</Prop>
        <Prop label="Attendance">{went > 0 && `${went} of ${past.length} classes ticked`}</Prop>
        <Prop label={L('study_type')}>{w.src.results ? <Seg label={L('study_type')} value={c.my_type} options={STUDY_TYPES} onChange={(type) => act('course.type', { course_id: c.id, type, share: c.read_share }, { now: (d) => ({ ...d, courses: d.courses.map((x) => (x.id === c.id ? { ...x, my_type: type } : x)) }) })} /> : STUDY_TYPES.find((x) => x[0] === c.study_type)?.[1]}</Prop>
        <Prop label={L('marking')}>{c.marking && <span className="pre">{c.marking}</span>}</Prop>
        <Prop label={L('description')}>{c.description && <span className="pre">{c.description}</span>}</Prop>
        <CustomValues form="course" value={c.custom} />
      </dl>
      {manage && <Btn icon={Pencil} onClick={() => setEdit(true)}>Edit details</Btn>}
      {edit && <CourseDetails c={c} onClose={() => setEdit(false)} reload={reload} />}
    </div>
  );
}
function CourseDetails({ c, onClose, reload }) {
  const { act, data } = useApp();
  const [v, set] = useState(c);
  const up = (k) => (x) => set({ ...v, [k]: x });
  const rules = data.app.form_rules.course || {};
  const F = ['instructor', 'instructor_contact', 'room', 'link', 'marking', 'description'].filter((k) => !rules[k]?.hidden);
  return (
    <Dialog wide title={`Edit ${c.title}`} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={async () => { if (await act('course.details', v, { ok: 'Course saved' })) { await reload?.(); onClose(); } }}>Save course</DoBtn></>}>
      <div className="form">
        {F.map((k) => <Field key={k} k={`form.course.${k}`} wide={k === 'marking' || k === 'description'}>{k === 'marking' || k === 'description' ? <Area value={v[k]} onChange={up(k)} /> : <Input value={v[k]} onChange={up(k)} />}</Field>)}
        <Field k="form.course.study_type" wide group><Seg value={v.study_type} onChange={up('study_type')} options={STUDY_TYPES} /></Field>
        <CustomFields form="course" value={v.custom} onChange={up('custom')} />
      </div>
    </Dialog>
  );
}

function Syllabus({ c, list, manage, own, reload }) {
  const { data, act } = useApp();
  const [edit, setEdit] = useState(null);
  const [ask, setAsk] = useAsk();
  const m = own ? mastery(list, data.progress) : null;
  const move = async (i, d) => { const ids = list.map((x) => x.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; await act('chapter.move', { course_id: c.id, ids }); await reload?.(); };
  return (
    <>
      <div className="bar">{m !== null && <p className="mastery"><span className="meter big"><i style={{ width: m + '%' }} /></span>{m}% studied <Help text="Mark how far you are in each chapter. The planner reads the unfinished ones first." /></p>}{manage && <Btn icon={Plus} kind="primary" onClick={() => setEdit({})}>Add chapters</Btn>}</div>
      {!list.length && <Empty>{manage ? 'No chapters yet. Paste the syllabus, one chapter per line.' : 'Your CR has not added the syllabus yet.'}</Empty>}
      <ol className="chapters">
        {list.map((x, i) => {
          const p = data.progress[x.id] || 0;
          return (
            <li key={x.id}>
              <div className="chapter-text"><b>{x.title}</b>{x.topics && <span className="pre muted">{x.topics}</span>}</div>
              {own && <div className="steps" role="group" aria-label={`Progress for ${x.title}`}>{[25, 50, 75, 100].map((s) => <button type="button" key={s} aria-pressed={p >= s} aria-label={`${s}%`} data-tip={{ 25: 'Started', 50: 'Half done', 75: 'Nearly done', 100: 'Finished' }[s]} onClick={() => act('progress.save', { chapter_id: x.id, percent: p === s ? s - 25 : s }, { now: (d) => ({ ...d, progress: { ...d.progress, [x.id]: p === s ? s - 25 : s } }) })} />)}</div>}
              {manage && <div className="mini-actions"><Btn icon={ChevronUp} tip="Move up" disabled={!i} onClick={() => move(i, -1)} /><Btn icon={ChevronDown} tip="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)} /><Btn icon={Pencil} tip="Edit chapter" onClick={() => setEdit(x)} /><Btn icon={Trash2} tip="Delete chapter" onClick={() => setAsk({ title: `Delete ${x.title}?`, body: 'Students lose their progress on this chapter.', yes: 'Delete chapter', onYes: async () => { await act('chapter.delete', { id: x.id, course_id: c.id }, { ok: 'Chapter deleted' }); await reload?.(); } })} /></div>}
            </li>
          );
        })}
      </ol>
      {edit && <ChapterDialog c={c} x={edit} onClose={() => setEdit(null)} reload={reload} />}
      {ask}
    </>
  );
}
function ChapterDialog({ c, x, onClose, reload }) {
  const { act } = useApp();
  const [v, set] = useState({ title: x.title || '', topics: x.topics || '' });
  const many = !x.id && v.title.trim().includes('\n');
  return (
    <Dialog title={x.id ? 'Edit chapter' : 'Add chapters'} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={async () => { if (await act('chapter.save', { id: x.id, course_id: c.id, ...v }, { ok: 'Syllabus saved' })) { await reload?.(); onClose(); } }}>Save</DoBtn></>}>
      <div className="form"><Field k="form.chapter.title" wide>{x.id ? <Input value={v.title} onChange={(title) => set({ ...v, title })} /> : <Area rows={5} value={v.title} onChange={(title) => set({ ...v, title })} />}</Field>{!many && <Field k="form.chapter.topics" wide><Area value={v.topics} onChange={(topics) => set({ ...v, topics })} /></Field>}</div>
    </Dialog>
  );
}
function Books({ c, list, manage, reload }) {
  const { act } = useApp();
  const [edit, setEdit] = useState(null);
  const [ask, setAsk] = useAsk();
  return (
    <>
      {manage && <div className="bar"><Btn icon={Plus} kind="primary" onClick={() => setEdit({})}>Add a book</Btn></div>}
      {!list.length && <Empty>{manage ? 'No books yet.' : 'Your CR has not added books yet.'}</Empty>}
      <ul className="books">
        {list.map((b) => (
          <li key={b.id}><BookOpen size={20} aria-hidden /><div><b>{b.title}</b><span>{[b.author, b.edition && `${b.edition} edition`].filter(Boolean).join(', ')}</span>{b.note && <span className="muted">{b.note}</span>}{b.link && <Ext href={b.link} />}</div>{b.main && <span className="state green">Main book</span>}
            {manage && <div className="mini-actions"><Btn icon={Pencil} tip="Edit book" onClick={() => setEdit(b)} /><Btn icon={Trash2} tip="Delete book" onClick={() => setAsk({ title: `Delete ${b.title}?`, yes: 'Delete book', onYes: async () => { await act('book.delete', { id: b.id, course_id: c.id }, { ok: 'Book deleted' }); await reload?.(); } })} /></div>}</li>
        ))}
      </ul>
      {edit && <BookDialog c={c} b={edit} onClose={() => setEdit(null)} reload={reload} />}
      {ask}
    </>
  );
}
function BookDialog({ c, b, onClose, reload }) {
  const { act } = useApp();
  const [v, set] = useState({ title: '', author: '', edition: '', link: '', note: '', main: false, ...b });
  const up = (k) => (x) => set({ ...v, [k]: x });
  return (
    <Dialog title={b.id ? 'Edit book' : 'Add a book'} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={async () => { if (await act('book.save', { ...v, course_id: c.id }, { ok: 'Book saved' })) { await reload?.(); onClose(); } }}>Save book</DoBtn></>}>
      <div className="form">{['title', 'author', 'edition', 'link', 'note'].map((k) => <Field key={k} k={`form.book.${k}`} need={k === 'title'} wide={k === 'title' || k === 'note'}><Input value={v[k]} onChange={up(k)} /></Field>)}<div className="field wide"><Check2 checked={v.main} onChange={up('main')}>This is the main textbook</Check2></div></div>
    </Dialog>
  );
}

/** Past classes with the topic taught and the person's own notes. */
export function ClassLog({ w, courseId, history }) {
  const { today } = useApp();
  const [find, setFind] = useState('');
  const [only, setOnly] = useState(false);
  const [count, setCount] = useState(30);
  const q = find.trim().toLowerCase();
  const all = w.occ(addDays(today, history ? -1500 : -240), today).filter((o) => o.tag?.kind === 'class' && !o.personal && !o.cancelled && (!courseId || o.course_id === courseId)).reverse();
  const list = all.filter((o) => {
    const note = w.notes.get(o.key)?.body || '';
    const log = w.logs.get(o.key);
    if (only && !note) return false;
    return !q || [w.name(o, true), o.course?.title, log?.topic, w.chapter.get(log?.chapter_id)?.title, note].join(' ').toLowerCase().includes(q);
  });
  const days = [...new Set(list.slice(0, count).map((o) => o.date))];
  return (
    <>
      <div className="bar"><Input value={find} onChange={setFind} placeholder="Search topics and notes" aria-label="Search topics and notes" /><Check2 checked={only} onChange={setOnly}>Only with my notes</Check2></div>
      {!list.length && <Empty>{q || only ? 'No class matches that.' : 'No classes have taken place yet.'}</Empty>}
      <div className="log">
        {days.map((d) => (
          <section key={d}><h2>{niceDate(d)}</h2>
            <div>{list.filter((o) => o.date === d).map((o) => {
              const log = w.logs.get(o.key);
              const note = w.notes.get(o.key)?.body;
              const topic = [w.chapter.get(log?.chapter_id)?.title, log?.topic].filter(Boolean).join(': ');
              const Tag = history ? 'div' : 'a';
              return <div key={o.key} className={cx('logwrap', 'c-' + w.colour(o))}>{!history && <DoneBox o={o} w={w} />}<Tag className={cx('logrow', 'c-' + w.colour(o))} {...(history ? {} : { href: `#/item/${o.item_id}/${o.orig_date}` })}><b>{w.name(o, true)}</b><span className={topic ? '' : 'muted'}>{topic || 'Topic not written yet'}</span>{note ? <span className="mynote">{history ? note : note.replace(/^\s*(#{1,3}|>|[-*])\s+(\[[ xX]\]\s*)?/gm, '').replace(/[*`]/g, '').slice(0, 180)}</span> : !history && <span className="write">Write your notes</span>}</Tag></div>;
            })}</div>
          </section>
        ))}
      </div>
      {list.length > count && <Btn onClick={() => setCount(count + 40)}>Show earlier classes</Btn>}
    </>
  );
}
export function Classes() {
  const { data, t, say } = useApp();
  const w = useWorld();
  const [course, setCourse] = useState(null);
  const [old, setOld] = useState(null);
  const others = data.semesters.filter((s) => data.past_semesters.includes(s.id) && s.id !== data.me.semester_id);
  const load = async (id) => { setCourse(null); if (!id || id === data.me.semester_id) { setOld(null); return; } try { const { result } = await rpc('history.load', { semester_id: id }); setOld({ ...result.data, semester_id: id }); } catch (e) { say(e.message, true); } };
  return (
    <Page title={t('classes.title')} tip={t('classes.tip')}>
      <div className="bar">
        {!!others.length && <Select aria-label="Semester" value={old?.semester_id || data.me.semester_id} onChange={load} options={data.semesters.filter((s) => s.id === data.me.semester_id || others.includes(s)).map((s) => [s.id, s.title])} />}
        <Select aria-label="Course" value={course} onChange={setCourse} empty="All courses" options={(old || data).courses.map((c) => [c.id, c.title])} />
      </div>
      {old ? <History key={old.semester_id} src={old} course={course} /> : <ClassLog w={w} courseId={course} />}
    </Page>
  );
}
function History({ src, course }) { return <ClassLog w={useWorld(src)} courseId={course} history />; }
export { weekdayOf };
