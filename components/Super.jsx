'use client';
// SuperUser dashboard: everything in the app.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Database, Download, Lock, Pencil, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { go, rpc, useApp } from './store.jsx';
import { Area, Btn, Check2, ColorPick, Course, CustomFields, DayPick, Dialog, DoBtn, Empty, Field, Input, Page, Section, Seg, Select, Switch, Tabs, Tag, cx, useAsk } from './ui.jsx';
import { DEFAULT_TEXTS, FIXED_FIELDS, FORM_FIELDS, TEXT_GROUPS } from '../shared/texts.js';
import { DAYS, niceDate } from '../shared/schedule.js';
import { STUDY_TYPES } from '../shared/planner.js';
import { num } from '../shared/marks.js';
import { OutlineDialog } from './Outline.jsx';
import { FormDialog } from './Settings.jsx';
import { TagDialog } from './Item.jsx';

const TABS = [['start', 'Overview'], ['people', 'People'], ['semesters', 'Semesters'], ['courses', 'Courses'], ['tags', 'Tags'], ['forms', 'Dialog fields'], ['texts', 'Texts and tooltips'], ['settings', 'App settings'], ['database', 'Database']];

export default function Super({ tab = 'start' }) {
  const { t, say, act } = useApp();
  const [s, set] = useState(null);
  const load = useCallback(async () => { try { set((await rpc('super.load')).result.super); } catch (e) { say(e.message, true); } }, [say]);
  useEffect(() => { load(); }, [load]);
  const run = useCallback(async (action, payload, ok) => { const r = await act(action, payload, { ok }); if (r) await load(); return r; }, [act, load]);
  const P = { s, run, load };
  return (
    <Page title={t('super.title')} tip={t('super.tip')} actions={<Btn onClick={() => go('cr/week')}>Open the routine</Btn>}>
      <Tabs value={tab} onChange={(v) => go('super/' + v)} options={TABS} label="SuperUser sections" />
      {!s ? <p className="muted">Loading</p> : { start: <Start {...P} />, people: <People {...P} />, semesters: <Semesters {...P} />, courses: <CoursesAdmin {...P} />, tags: <Tags {...P} />, forms: <Forms {...P} />, texts: <Texts {...P} />, settings: <AppSettings key={s.settings.app_name} {...P} />, database: <Db /> }[tab] || null}
    </Page>
  );
}

function Start({ s, run }) {
  const { data } = useApp();
  const crs = s.users.filter((u) => u.role === 'cr');
  const active = data.semesters.filter((x) => s.users.some((u) => u.semester_id === x.id) || s.courses.some((c) => c.semester_id === x.id));
  const [ask, setAsk] = useAsk();
  const steps = [
    [s.courses.some((c) => !c.sample), 'Add the courses of a semester', 'courses'],
    [data.semesters.some((x) => x.start_date), 'Set when the semester starts and ends', 'semesters'],
    [s.users.length > 1, 'Share the app link, so students can sign up', 'people'],
    [s.parts.some((p) => s.courses.some((c) => c.id === p.course_id && !c.sample)), 'Set the outline of each course, so marks can be worked out', 'courses'],
    [crs.length > 0, 'Appoint a CR for each semester', 'people'],
    [s.entries > 0 && s.courses.some((c) => !c.sample && c.entries), 'Put in the weekly routine, or let the CR do it', null],
  ];
  const left = steps.filter((x) => !x[0]);
  const last = s.last_runs.evening || s.last_runs.morning;
  return (
    <div className="desk">
      <div>
        {!!left.length && <Section title="To get going"><ul className="steps-list">{steps.map(([ok, l, to]) => <li key={l} className={ok ? 'ok' : ''}><Check2 checked={ok} disabled onChange={() => {}}><a href={to ? `#/super/${to}` : '#/cr/week'}>{l}</a></Check2></li>)}</ul></Section>}
        <Section title="Semesters in use">
          {!active.length && <Empty>No semester has courses or students yet.</Empty>}
          <div className="tablewrap"><table><thead><tr><th>Semester</th><th>Students</th><th>Courses</th><th>CR</th></tr></thead><tbody>{active.map((x) => { const n = s.courses.filter((c) => c.semester_id === x.id); const core = n.filter((c) => c.kind === 'core').length; const cr = crs.filter((u) => u.cr_semesters.includes(x.id)); return <tr key={x.id}><td>{x.title}</td><td>{s.users.filter((u) => u.semester_id === x.id).length}</td><td>{n.length}{core !== x.core_count && <span className="late"> ({core} of {x.core_count} core)</span>}</td><td>{cr.length ? cr.map((u) => u.nickname).join(', ') : <span className="late">None</span>}</td></tr>; })}</tbody></table></div>
        </Section>
      </div>
      <aside>
        <Section title="The app now"><dl className="props"><div className="prop"><dt>Accounts</dt><dd>{s.users.length}</dd></div><div className="prop"><dt>Routine entries</dt><dd>{s.entries}</dd></div><div className="prop"><dt>Phones with reminders</dt><dd>{s.devices}</dd></div><div className="prop"><dt>Database size</dt><dd>{(s.bytes / 1048576).toFixed(1)} MB</dd></div><div className="prop"><dt>Last daily reminder</dt><dd>{last ? niceDate(last) : 'Not yet'}</dd></div></dl></Section>
        <Section title="Sample data" tip="Example courses in semesters 3 and 5, with a routine, exams and syllabus. All names are made up."><p className="muted">Try the app with example courses before you add the real ones.</p>{s.courses.some((c) => c.sample) ? <Btn icon={Trash2} onClick={() => setAsk({ title: 'Remove the sample data?', body: 'Deletes every sample course with its routine, syllabus and any notes written for it. Your own courses stay.', yes: 'Remove sample data', onYes: () => run('sample.remove', {}, 'Sample data removed') })}>Remove sample data</Btn> : <DoBtn run={() => run('sample.load', {}, 'Sample data added')}>Load sample data</DoBtn>}</Section>
      </aside>
      {ask}
    </div>
  );
}

function People({ s, run }) {
  const { data } = useApp();
  const [find, setFind] = useState('');
  const [sem, setSem] = useState(null);
  const [edit, setEdit] = useState(null);
  const [add, setAdd] = useState(false);
  const title = (id) => data.semesters.find((x) => x.id === id)?.title || 'Not chosen';
  const list = s.users.filter((u) => (!sem || u.semester_id === sem) && `${u.name} ${u.nickname} ${u.class_id}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <>
      <div className="bar"><Input value={find} onChange={setFind} placeholder="Search by name or class ID" aria-label="Search people" /><Select aria-label="Semester" value={sem} onChange={setSem} empty="All semesters" options={data.semesters.map((x) => [x.id, x.title])} /><Btn icon={Plus} onClick={() => setAdd(true)}>Add a person</Btn></div>
      <div className="tablewrap"><table className="cards-sm"><thead><tr><th>Name</th><th>Class ID</th><th>Semester</th><th>Role</th><th>Last here</th><th><span className="sr">Actions</span></th></tr></thead><tbody>
        {list.map((u) => <tr key={u.id} className={u.disabled ? 'dim' : ''}><td><b>{u.name}</b> <span className="muted">{u.nickname}</span></td><td>{u.class_id}</td><td>{title(u.semester_id)}</td><td>{u.role === 'super' ? 'SuperUser' : u.role === 'cr' ? `CR of ${u.cr_semesters.map(title).join(', ')}` : 'Student'}{u.role === 'cr' && <span className={cx('crtag', 'c-' + u.cr_color)}>{u.cr_label || u.nickname}</span>}{u.disabled && ', switched off'}</td><td>{u.last_seen ? niceDate(u.last_seen.slice(0, 10)) : 'Never'}</td><td><Btn icon={Pencil} onClick={() => setEdit(u)}>Manage</Btn></td></tr>)}
      </tbody></table></div>
      {!list.length && <Empty>Nobody matches that.</Empty>}
      {edit && <PersonDialog u={edit} run={run} onClose={() => setEdit(null)} />}
      {add && <FormDialog title="Add a person" init={{}} yes="Add person" fields={[['name', { k: 'form.auth.name' }], ['nickname', { k: 'form.auth.nickname' }], ['class_id', { k: 'form.auth.class_id' }], ['password', { label: 'First password', tip: 'Tell them this password. They can change it in Settings.' }]]} run={(v) => run('user.save', v, 'Person added')} onClose={() => setAdd(false)} />}
    </>
  );
}
function PersonDialog({ u, run, onClose }) {
  const { data } = useApp();
  const [v, set] = useState({ name: u.name, nickname: u.nickname, class_id: u.class_id, role: u.role, cr_label: u.cr_label || '', cr_color: u.cr_color || 'indigo', cr_semesters: u.cr_semesters.length ? u.cr_semesters : u.semester_id ? [u.semester_id] : [] });
  const [pw, setPw] = useState('');
  const [ask, setAsk] = useAsk();
  const self = u.id === data.me.id;
  const up = (k) => (x) => set({ ...v, [k]: x });
  return (
    <Dialog wide title={u.name} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={async () => { if (await run('user.save', { id: u.id, ...v }, 'Saved')) onClose(); }}>Save</DoBtn></>}>
      <div className="form">
        <Field k="form.auth.name"><Input value={v.name} onChange={up('name')} /></Field><Field k="form.auth.nickname"><Input value={v.nickname} onChange={up('nickname')} /></Field><Field k="form.auth.class_id"><Input value={v.class_id} onChange={up('class_id')} /></Field>
        {!self && <Field label="Role" wide group tip="A CR can change the routine, syllabus and books of the semesters you pick."><Seg value={v.role} onChange={up('role')} options={[['student', 'Student'], ['cr', 'CR'], ['super', 'SuperUser']]} /></Field>}
        {v.role === 'cr' && <Field label="CR of" wide group><div className="chapterpick">{data.semesters.map((s) => <Check2 key={s.id} checked={v.cr_semesters.includes(s.id)} onChange={(on) => up('cr_semesters')(on ? [...v.cr_semesters, s.id] : v.cr_semesters.filter((x) => x !== s.id))}>{s.title}</Check2>)}</div></Field>}
        {v.role === 'cr' && <Field label="CR tag" tip="When a semester has two or more CRs, every routine entry shows the tag of the CR who gave it."><Input value={v.cr_label} onChange={up('cr_label')} maxLength={16} placeholder={`Empty: ${v.nickname}`} /></Field>}
        {v.role === 'cr' && <Field label="Preview" group><p><span className={cx('crtag', 'c-' + v.cr_color)}>{v.cr_label || v.nickname}</span></p></Field>}
        {v.role === 'cr' && <Field label="Colour of the tag" wide group><ColorPick value={v.cr_color} onChange={up('cr_color')} /></Field>}
        {v.role === 'super' && !self && <p className="warn wide">A second SuperUser can change everything, including the database and your account.</p>}
      </div>
      {!self && <><hr /><div className="form"><Field label="Set a new password" tip="For people who forgot theirs. They are signed out everywhere."><Input value={pw} onChange={setPw} placeholder="At least 6 characters" autoComplete="off" /></Field><div className="field end"><DoBtn disabled={pw.length < 6} run={async () => { if (await run('user.password', { id: u.id, password: pw }, 'Password changed')) setPw(''); }}>Set password</DoBtn></div></div>
        <div className="row-actions"><DoBtn run={async () => { if (await run('user.save', { id: u.id, disabled: !u.disabled }, u.disabled ? 'Account is on' : 'Account is off')) onClose(); }}>{u.disabled ? 'Switch account on' : 'Switch account off'}</DoBtn><Btn kind="quiet" icon={Trash2} onClick={() => setAsk({ title: `Delete ${u.name}?`, body: 'Their notes, plans and personal routine are removed for good. Switching the account off keeps them.', yes: 'Delete account', onYes: async () => { if (await run('user.delete', { id: u.id }, 'Account deleted')) onClose(); } })}>Delete account</Btn></div></>}
      {ask}
    </Dialog>
  );
}

function Semesters({ s, run }) {
  const { data } = useApp();
  const [edit, setEdit] = useState(null);
  const [track, setTrack] = useState(null);
  const [ask, setAsk] = useAsk();
  return (
    <>
      <div className="bar"><Btn icon={Plus} onClick={() => setEdit({ title: `Semester ${data.semesters.length + 1}`, core_count: 3, major_count: 2, minor_count: 1, is_open: true })}>Add a semester</Btn></div>
      <div className="tablewrap"><table className="cards-sm"><thead><tr><th>Semester</th><th>Dates</th><th>Courses each student takes</th><th>Students can join</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{data.semesters.map((x) => <tr key={x.id}><td><b>{x.title}</b></td><td>{x.start_date ? `${niceDate(x.start_date, { weekday: false })} to ${x.end_date ? niceDate(x.end_date, { weekday: false, year: true }) : 'open end'}` : <span className="muted">Not set</span>}</td><td>{[`${x.core_count} core`, x.major_count && `${x.major_count} major`, x.minor_count && `${x.minor_count} minor`].filter(Boolean).join(', ')}</td><td>{x.is_open ? 'Yes' : 'No'}</td><td><Btn icon={Pencil} onClick={() => setEdit(x)}>Edit</Btn></td></tr>)}</tbody></table></div>
      <Section title="Subject areas for major and minor" tip="Students pick one as their major and another as their minor." actions={<Btn icon={Plus} onClick={() => setTrack({})}>Add subject area</Btn>}>
        <ul className="offs">{data.tracks.map((x) => <li key={x.id}><b>{x.name}</b><span>{s.courses.filter((c) => c.track_id === x.id).length} courses</span><Btn icon={Pencil} tip="Rename" onClick={() => setTrack(x)} /><Btn icon={Trash2} tip="Delete" onClick={() => setAsk({ title: `Delete ${x.name}?`, yes: 'Delete', onYes: () => run('track.delete', { id: x.id }) })} /></li>)}</ul>
      </Section>
      {edit && <SemesterDialog x={edit} run={run} onClose={() => setEdit(null)} setAsk={setAsk} />}
      {track && <FormDialog title={track.id ? 'Rename subject area' : 'Add subject area'} init={{ name: track.name || '' }} yes="Save" fields={[['name', { label: 'Name', hint: 'e.g. Finance' }]]} run={(v) => run('track.save', { id: track.id, ...v }, 'Saved')} onClose={() => setTrack(null)} />}
      {ask}
    </>
  );
}
function SemesterDialog({ x, run, onClose, setAsk }) {
  const [v, set] = useState(x);
  const up = (k) => (y) => set({ ...v, [k]: y });
  return (
    <Dialog title={x.id ? `Edit ${x.title}` : 'Add a semester'} onClose={onClose} foot={<>{x.id && <Btn kind="quiet" icon={Trash2} onClick={() => { onClose(); setAsk({ title: `Delete ${x.title}?`, body: 'Only an empty semester can be deleted.', yes: 'Delete semester', onYes: () => run('semester.delete', { id: x.id }, 'Semester deleted') }); }}>Delete</Btn>}<Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={async () => { if (await run('semester.save', v, 'Semester saved')) onClose(); }}>Save semester</DoBtn></>}>
      <div className="form">
        <Field label="Name" wide><Input value={v.title} onChange={up('title')} /></Field>
        <Field label="First day" tip="Weekly classes start from this day."><Input type="date" value={v.start_date} onChange={up('start_date')} /></Field><Field label="Last day" tip="Weekly classes stop after this day."><Input type="date" value={v.end_date} onChange={up('end_date')} /></Field>
        <Field label="Finals week from" tip="The one viva for all courses goes in this week."><Input type="date" value={v.finals_from} onChange={up('finals_from')} /></Field><Field label="Finals week until"><Input type="date" value={v.finals_until} onChange={up('finals_until')} /></Field>
      </div>
      <div className="form three">{[['core_count', 'Core courses', 'Given to everyone.'], ['major_count', 'Major courses', 'How many each student picks from their major.'], ['minor_count', 'Minor courses', 'How many each student picks from their minor.']].map(([k, l, tip]) => <Field key={k} label={l} tip={tip}><Input type="number" min={0} max={20} value={v[k]} onChange={up(k)} /></Field>)}</div>
      <Switch checked={v.is_open} onChange={up('is_open')}>Students can join this semester</Switch>
    </Dialog>
  );
}

const KIND = { core: 'Core', major: 'Major only', minor: 'Minor only', either: 'Major or minor' };
function CoursesAdmin({ s, run, load }) {
  const { data } = useApp();
  const [sem, setSem] = useState(data.me.semester_id || s.courses[0]?.semester_id || data.semesters[0]?.id);
  const [edit, setEdit] = useState(null);
  const [outline, setOutline] = useState(null);
  const [ask, setAsk] = useAsk();
  const x = data.semesters.find((y) => y.id === sem);
  const partsOf = (id) => s.parts.filter((p) => p.course_id === id);
  const list = s.courses.filter((c) => c.semester_id === sem);
  const core = list.filter((c) => c.kind === 'core');
  const row = (c) => <tr key={c.id} className={'c-' + c.color}><td><Course c={c} /> <b>{c.title}</b> <span className="muted">{c.code}</span>{c.sample && <span className="state amber">Sample</span>}</td><td>{c.instructor || <span className="muted">Not added</span>}</td><td>{KIND[c.kind]}{c.kind !== 'core' && `, picked by ${c.picked}`}</td><td>{c.entries} in routine</td><td><button type="button" className={cx('linkish', !partsOf(c.id).length && 'late')} onClick={() => setOutline(c)}>{partsOf(c.id).length ? partsOf(c.id).reduce((a, p) => { a[p.kind === 'final' ? 1 : 0] += p.marks; return a; }, [0, 0]).join(' + ') : 'Set outline'}</button></td><td><Btn icon={Pencil} tip="Edit course" onClick={() => setEdit(c)} /><Btn icon={Trash2} tip="Delete course" onClick={() => setAsk({ title: `Delete ${c.title}?`, body: `This also deletes its syllabus, books, ${c.entries} routine entries and every note students wrote for it. It cannot be undone.`, yes: 'Delete course', onYes: () => run('course.delete', { id: c.id }, 'Course deleted') })} /></td></tr>;
  const T = ({ rows }) => <div className="tablewrap"><table className="cards-sm"><thead><tr><th>Course</th><th>Instructor</th><th>Type</th><th>Routine</th><th>Outline</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{rows.map(row)}</tbody></table></div>;
  return (
    <>
      <div className="bar"><Select aria-label="Semester" value={sem} onChange={setSem} options={data.semesters.map((y) => [y.id, `${y.title} (${s.courses.filter((c) => c.semester_id === y.id).length})`])} /><Btn kind="primary" icon={Plus} onClick={() => setEdit({ semester_id: sem, kind: 'core', color: ['green', 'blue', 'orange', 'violet', 'rose', 'teal', 'amber', 'indigo', 'lime', 'magenta', 'cyan', 'brown'][list.length % 12] })}>Add a course</Btn></div>
      <Section title="Core courses" tip="Every student of the semester gets these.">{core.length !== x?.core_count && <p className="warn">{x?.title} should have {x?.core_count} core courses. It has {core.length}.</p>}{core.length ? <T rows={core} /> : <Empty>No core courses yet.</Empty>}</Section>
      {(x?.major_count > 0 || x?.minor_count > 0 || list.length > core.length) && <Section title="Major and minor courses" tip={`Each student picks ${x?.major_count} major and ${x?.minor_count} minor.`}>{data.tracks.filter((t) => list.some((c) => c.track_id === t.id)).map((t) => <div key={t.id}><h3>{t.name}</h3><T rows={list.filter((c) => c.track_id === t.id)} /></div>)}{list.length === core.length && <Empty>No major or minor courses yet. Add a course and choose its type.</Empty>}</Section>}
      {edit && <CourseDialog c={edit} run={run} onClose={() => setEdit(null)} />}
      {outline && <OutlineDialog c={outline} parts={partsOf(outline.id)} siblings={list} onClose={() => setOutline(null)} onSaved={async () => { setOutline(null); await load(); }} />}
      {ask}
    </>
  );
}
function CourseDialog({ c, run, onClose }) {
  const { data } = useApp();
  const [v, set] = useState({ title: '', code: '', short: '', credit: '', instructor: '', instructor_contact: '', room: '', link: '', description: '', marking: '', custom: {}, track_id: null, ...c });
  const up = (k) => (x) => set({ ...v, [k]: x });
  const rules = data.app.form_rules.course || {};
  const T = (k, wide) => !rules[k]?.hidden && <Field k={`form.course.${k}`} need={k === 'title'} wide={wide}>{k === 'description' || k === 'marking' ? <Area value={v[k]} onChange={up(k)} rows={2} /> : <Input value={v[k]} onChange={up(k)} />}</Field>;
  return (
    <Dialog wide title={c.id ? `Edit ${c.title}` : 'Add a course'} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={async () => { if (await run('course.save', v, 'Course saved')) onClose(); }}>Save course</DoBtn></>}>
      <div className="form">
        {T('title', true)}{T('code')}{T('short')}
        <Field k="form.course.semester_id"><Select value={v.semester_id} onChange={up('semester_id')} options={data.semesters.map((s) => [s.id, s.title])} /></Field>
        <Field k="form.course.kind"><Select value={v.kind} onChange={up('kind')} options={Object.entries(KIND)} /></Field>
        {v.kind !== 'core' && <Field k="form.course.track_id" need wide><Select value={v.track_id} onChange={up('track_id')} empty="Choose a subject area" options={data.tracks.map((t) => [t.id, t.name])} /></Field>}
        <Field k="form.course.study_type" wide group><Seg value={v.study_type || 'theory'} onChange={up('study_type')} options={STUDY_TYPES} /></Field>
        <Field k="form.course.color" wide group><ColorPick value={v.color} onChange={up('color')} /></Field>
        {T('instructor')}{T('instructor_contact')}{T('credit')}{T('room')}{T('link', true)}{T('marking', true)}{T('description', true)}
        <CustomFields form="course" value={v.custom} onChange={up('custom')} />
      </div>
    </Dialog>
  );
}

function Tags({ run }) {
  const { data } = useApp();
  const list = data.tags.filter((t) => !t.owner_id);
  const [edit, setEdit] = useState(null);
  const [ask, setAsk] = useAsk();
  const K = { class: 'Class, with notes', exam: 'Exam, with study time before it', deadline: 'Deadline, with work time before it', other: 'Anything else' };
  const move = (i, d) => { const ids = list.map((x) => x.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; run('tag.move', { ids }); };
  return (
    <>
      <div className="bar"><Btn kind="primary" icon={Plus} onClick={() => setEdit({})}>New tag</Btn></div>
      <div className="tablewrap"><table className="cards-sm"><thead><tr><th>Tag</th><th>Treated as</th><th>Reminders</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{list.map((x, i) => <tr key={x.id}><td><Tag tag={x} /></td><td>{K[x.kind]}{x.groupable && ', can be group work'}</td><td>{x.remind_days.length ? `${[...x.remind_days].sort((a, b) => b - a).join(', ')} days before` : <span className="muted">None</span>}</td><td><Btn icon={ChevronUp} tip="Move up" disabled={!i} onClick={() => move(i, -1)} /><Btn icon={ChevronDown} tip="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)} /><Btn icon={Pencil} tip="Edit tag" onClick={() => setEdit(x)} /><Btn icon={Trash2} tip="Delete tag" onClick={() => setAsk({ title: `Delete ${x.name}?`, body: 'A tag that is in use cannot be deleted.', yes: 'Delete tag', onYes: () => run('tag.delete', { id: x.id }) })} /></td></tr>)}</tbody></table></div>
      {edit && <TagDialog official tag={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => setEdit(null)} />}
      {ask}
    </>
  );
}

const TYPES = [['text', 'Short text'], ['long', 'Long text'], ['number', 'Number'], ['date', 'Date'], ['time', 'Time'], ['choice', 'Choose from a list'], ['checkbox', 'Tick box'], ['link', 'Link']];
function Forms({ run }) {
  const { data, t } = useApp();
  const [form, setForm] = useState('routine');
  const [edit, setEdit] = useState(null);
  const [word, setWord] = useState(null);
  const [ask, setAsk] = useAsk();
  const rules = data.app.form_rules[form] || {};
  const extra = data.fields.filter((f) => f.form === form);
  const move = (i, d) => { const ids = extra.map((x) => x.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; run('field.move', { ids }); };
  return (
    <>
      <div className="bar"><Seg label="Dialog" value={form} onChange={setForm} options={[['routine', 'Routine dialog'], ['personal', 'Personal routine'], ['course', 'Course form']]} /><Btn kind="primary" icon={Plus} onClick={() => setEdit({ form, type: 'text', options: [], tag_ids: [] })}>Add a field</Btn></div>
      <Section title="Fields you added" tip="They appear in the dialog and on the entry itself.">
        {!extra.length && <Empty>None yet. For example: "Seat plan" for exams, or "Group size" for presentations.</Empty>}
        {!!extra.length && <div className="tablewrap"><table className="cards-sm"><tbody>{extra.map((f, i) => <tr key={f.id}><td><b>{f.label}</b>{f.required && <span className="need">needed</span>}</td><td>{TYPES.find((x) => x[0] === f.type)[1]}</td><td>{f.tag_ids.length ? f.tag_ids.map((id) => data.tags.find((x) => x.id === id)).filter(Boolean).map((x) => <Tag key={x.id} tag={x} />) : form !== 'course' && <span className="muted">Every tag</span>}</td><td><Btn icon={ChevronUp} tip="Move up" disabled={!i} onClick={() => move(i, -1)} /><Btn icon={ChevronDown} tip="Move down" disabled={i === extra.length - 1} onClick={() => move(i, 1)} /><Btn icon={Pencil} tip="Edit field" onClick={() => setEdit(f)} /><Btn icon={Trash2} tip="Delete field" onClick={() => setAsk({ title: `Delete ${f.label}?`, body: 'What people already filled in will no longer be shown.', yes: 'Delete field', onYes: () => run('field.delete', { id: f.id }) })} /></td></tr>)}</tbody></table></div>}
      </Section>
      <Section title="Built-in fields" tip="Hide what you do not need, or change the words.">
        <div className="tablewrap"><table className="cards-sm"><tbody>{FORM_FIELDS[form].filter((f) => f !== 'apply_from').map((f) => { const r = rules[f] || {}; const fixed = FIXED_FIELDS.includes(f) || (form === 'course' && f === 'title'); return <tr key={f}><td><b>{t(`form.${form}.${f}.label`)}</b></td><td>{fixed ? <span className="muted">Always shown</span> : <Switch checked={!r.hidden} onChange={(on) => run('field.rule', { form, key: f, hidden: !on, required: r.required })}>Show</Switch>}</td><td>{!fixed && form !== 'course' && ['title', 'room', 'marks', 'link', 'details'].includes(f) && !r.hidden && <Switch checked={r.required} onChange={(on) => run('field.rule', { form, key: f, hidden: false, required: on })}>Needed</Switch>}</td><td><Btn icon={Pencil} onClick={() => setWord(`form.${form}.${f}`)}>Words</Btn></td></tr>; })}</tbody></table></div>
      </Section>
      {edit && <FieldDialog f={edit} run={run} onClose={() => setEdit(null)} />}
      {word && <Dialog title={`Words for ${t(word + '.label')}`} onClose={() => setWord(null)}><div className="form">{[['label', 'Label'], ['hint', 'Example line'], ['tip', 'Tooltip']].filter(([k]) => k !== 'hint' || DEFAULT_TEXTS[`${word}.hint`]).map(([k, l]) => <TextRow key={k} k={`${word}.${k}`} name={l} run={run} />)}</div></Dialog>}
      {ask}
    </>
  );
}
function FieldDialog({ f, run, onClose }) {
  const { data } = useApp();
  const [v, set] = useState({ label: '', placeholder: '', tooltip: '', required: false, ...f, choices: (f.options || []).join('\n') });
  const up = (k) => (x) => set({ ...v, [k]: x });
  return (
    <Dialog wide title={f.id ? `Edit ${f.label}` : 'Add a field'} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={async () => { if (await run('field.save', { ...v, options: v.choices.split('\n') }, 'Field saved')) onClose(); }}>Save field</DoBtn></>}>
      <div className="form">
        <Field label="Name of the field" need><Input value={v.label} onChange={up('label')} placeholder="e.g. Seat plan" /></Field>
        <Field label="Type"><Select value={v.type} onChange={up('type')} options={TYPES} /></Field>
        {v.type === 'choice' && <Field label="Choices" wide tip="One per line."><Area value={v.choices} onChange={up('choices')} placeholder={'Open book\nClosed book'} /></Field>}
        {v.type !== 'checkbox' && <Field label="Example line" tip="The grey text inside the empty field."><Input value={v.placeholder} onChange={up('placeholder')} /></Field>}
        <Field label="Tooltip" tip="Shown when someone taps the question mark."><Input value={v.tooltip} onChange={up('tooltip')} /></Field>
        {v.form !== 'course' && <Field label="Show it only for" wide group tip="Choose no tag to show it every time."><div className="tagpick">{data.tags.filter((t) => !t.owner_id).map((t) => <button type="button" key={t.id} className={cx('tag', 'c-' + t.color)} aria-pressed={v.tag_ids.includes(t.id)} onClick={() => up('tag_ids')(v.tag_ids.includes(t.id) ? v.tag_ids.filter((x) => x !== t.id) : [...v.tag_ids, t.id])}>{t.name}</button>)}</div></Field>}
        {v.type !== 'checkbox' && <div className="field wide"><Check2 checked={v.required} onChange={up('required')}>People have to fill this in</Check2></div>}
      </div>
    </Dialog>
  );
}

function TextRow({ k, name, run }) {
  const { data, t } = useApp();
  const cur = data.texts[k] ?? DEFAULT_TEXTS[k] ?? '';
  const [v, set] = useState(cur);
  useEffect(() => set(cur), [cur]);
  const changed = data.texts[k] !== undefined;
  return (
    <div className="field wide"><div className="field-top"><label className="lab" htmlFor={k}>{name}</label>{changed && <button type="button" className="linkish" onClick={() => run('text.save', { key: k, value: null }, 'Back to the original')}>Use the original</button>}</div>
      <input id={k} className="input" value={v} placeholder={k.endsWith('.hint') ? 'No example line' : k.endsWith('.tip') ? 'No tooltip' : t(k)} onChange={(e) => set(e.target.value)} onBlur={() => v !== cur && run('text.save', { key: k, value: v }, 'Text saved')} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></div>
  );
}
function Texts({ run }) {
  const { data } = useApp();
  const [find, setFind] = useState('');
  const [group, setGroup] = useState('form.routine');
  const q = find.trim().toLowerCase();
  const KN = { label: 'label', hint: 'example line', tip: 'tooltip', text: '' };
  const rows = (q ? TEXT_GROUPS.flatMap((g) => g.rows.map((r) => ({ ...r, g: g.name }))) : TEXT_GROUPS.find((g) => g.id === group).rows).filter((r) => !q || `${data.texts[r.key] ?? ''} ${DEFAULT_TEXTS[r.key]} ${r.field}`.toLowerCase().includes(q)).slice(0, 80);
  return (
    <>
      <div className="bar"><Input value={find} onChange={setFind} placeholder="Search every label, example line and tooltip" aria-label="Search texts" />{!q && <Select aria-label="Part of the app" value={group} onChange={setGroup} options={TEXT_GROUPS.map((g) => [g.id, g.name])} />}</div>
      <p className="muted small">Changes are saved when you leave a field, and everyone sees them. Write {'{app}'} where the app's name should appear.</p>
      <div className="form texts">{rows.map((r) => <TextRow key={r.key} k={r.key} run={run} name={r.kind === 'text' ? r.key.replace(/[._]/g, ' ') : r.key.startsWith('form.') ? `${r.g ? r.g + ': ' : ''}${r.field}, ${KN[r.kind]}` : `${r.key.replace(/\.tip$/, '').replace(/[._]/g, ' ')}, tooltip`} />)}</div>
      {!rows.length && <Empty>No text matches that.</Empty>}
    </>
  );
}

function AppSettings({ s, run }) {
  const [v, set] = useState(s.settings);
  const [h, setH] = useState({ title: '', from_date: '', until_date: '' });
  const up = (k) => (x) => set({ ...v, [k]: x });
  return (
    <div className="narrow">
      <div className="form">
        <Field label="Name of the app" tip="Phones that already installed it keep the old name under the icon."><Input value={v.app_name} onChange={up('app_name')} maxLength={30} /></Field>
        <Field label="Time zone"><Input value={v.timezone} onChange={up('timezone')} /></Field>
        <Field label="The week starts on"><Select value={v.week_start} onChange={up('week_start')} options={DAYS.map((d, i) => [i, d])} /></Field>
        <Field label="Join code" tip="When set, new people need it to sign up. Share it with your class only."><Input value={v.join_code} onChange={up('join_code')} placeholder="Empty: anyone can join" /></Field>
        <div className="field wide"><Switch checked={v.signup_open} onChange={up('signup_open')} tip="When off, only you can add people.">People can create accounts</Switch></div>
      </div>
      <h3>Marks and attendance</h3>
      <div className="form">
        <Field label="Attendance needed for the final" tip="In percent of all classes."><Input type="number" min={0} max={100} value={v.attendance_min} onChange={up('attendance_min')} /></Field>
        <Field label="Marks before the final" tip="What the outline of a course should add up to without the final."><Input type="number" min={0} max={100} value={v.internal_marks} onChange={up('internal_marks')} /></Field>
        <Field label="Grading system" wide group tip="The lowest mark for each grade, out of 100."><div className="gradeedit"><span>From mark</span><span>Grade</span><span>Point</span><span />{v.grades.map((g, i) => { const set2 = (p) => up('grades')(v.grades.map((y, j) => (j === i ? { ...y, ...p } : y))); return [<Input key={i + 'm'} aria-label={`Lowest mark for ${g.letter}`} inputMode="decimal" value={g.min} onChange={(min) => set2({ min })} />, <Input key={i + 'l'} aria-label="Grade" value={g.letter} maxLength={4} onChange={(letter) => set2({ letter })} />, <Input key={i + 'p'} aria-label={`Point for ${g.letter}`} inputMode="decimal" value={g.point} onChange={(point) => set2({ point })} />, <Btn key={i + 'd'} icon={Trash2} tip="Remove grade" onClick={() => up('grades')(v.grades.filter((_, j) => j !== i))} />]; })}</div><Btn icon={Plus} onClick={() => up('grades')([...v.grades, { min: '', letter: '', point: '' }])}>Add a grade</Btn></Field>
      </div>
      <DoBtn kind="primary" run={() => run('settings.save', { ...v, grades: v.grades.map((g) => ({ ...g, min: num(g.min), point: num(g.point) })) }, 'Settings saved')}>Save settings</DoBtn>
      <Section title="Days off for every semester" tip="CRs add days off for their own semester. These apply to all.">
        <div className="form"><Field k="form.holiday.title" wide><Input value={h.title} onChange={(title) => setH({ ...h, title })} /></Field><Field k="form.holiday.from_date"><Input type="date" value={h.from_date} onChange={(from_date) => setH({ ...h, from_date })} /></Field><Field k="form.holiday.until_date"><Input type="date" value={h.until_date} onChange={(until_date) => setH({ ...h, until_date })} /></Field></div>
        <DoBtn icon={Plus} run={async () => { if (await run('holiday.save', { ...h, semester_id: null }, 'Days off added')) setH({ title: '', from_date: '', until_date: '' }); }}>Add days off</DoBtn>
      </Section>
    </div>
  );
}

// ---- database ----
function Db() {
  const { say, signedOut } = useApp();
  const [tables, setTables] = useState(null);
  const [locked, setLocked] = useState(false);
  const [pw, setPw] = useState('');
  const [table, setTable] = useState(null);
  const [ask, setAsk] = useAsk();
  const file = useRef(null);
  const call = useCallback(async (action, payload) => { try { return (await rpc(action, payload)).result; } catch (e) { if (e.status === 423) setLocked(true); else say(e.message, true); return null; } }, [say]);
  const load = useCallback(async () => { const r = await call('db.tables'); if (r) { setTables(r.tables); setLocked(false); } }, [call]);
  useEffect(() => { load(); }, [load]);
  if (locked) return <form className="narrow lock" onSubmit={async (e) => { e.preventDefault(); if (await call('db.unlock', { password: pw })) { setPw(''); load(); } }}><Lock size={22} aria-hidden /><p>The database holds everyone's data. Enter your password to open it for 20 minutes.</p><div className="form"><Field label="Your password" wide><Input type="password" value={pw} onChange={setPw} autoComplete="current-password" /></Field></div><Btn type="submit" kind="primary">Unlock</Btn></form>;
  if (!tables) return <p className="muted">Loading</p>;
  const backup = async () => { const r = await call('db.export'); if (!r) return; const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(r.backup)], { type: 'application/json' })), download: `backup-${r.backup.made_at.slice(0, 10)}.json` }); a.click(); };
  const restore = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; let backup; try { backup = JSON.parse(await f.text()); } catch { say('That file is not a backup.', true); return; } setAsk({ title: 'Replace everything with this backup?', body: `All current accounts, courses, routines and notes are removed and replaced with the backup from ${backup.made_at?.slice(0, 10) || 'an unknown date'}. Everyone has to sign in again. Download a fresh backup first if you are not sure.`, yes: 'Replace everything', onYes: async () => { if (await call('db.import', { backup })) { say('Backup restored. Sign in again.'); await signedOut(); } } }); };
  return (
    <>
      <div className="bar"><Btn icon={Download} onClick={backup}>Download backup</Btn><Btn icon={Upload} onClick={() => file.current.click()}>Restore backup</Btn><input ref={file} type="file" accept="application/json,.json" hidden onChange={restore} /></div>
      <p className="muted small">Changes here skip the app's checks. The backup file contains everyone's notes and protected passwords, so keep it private.</p>
      <div className="dbgrid">
        <nav className="dbtables" aria-label="Tables"><button type="button" aria-pressed={table === null} onClick={() => setTable(null)}><Database size={15} aria-hidden /> Run SQL</button>{tables.map((t) => <button type="button" key={t.name} aria-pressed={t.name === table} onClick={() => setTable(t.name)}>{t.name.replace(/_/g, ' ')} <span>{t.rows}</span></button>)}</nav>
        <div className="dbmain">{table ? <Rows key={table} table={table} call={call} onChange={load} setAsk={setAsk} /> : <Sql call={call} onChange={load} setAsk={setAsk} />}</div>
      </div>
      {ask}
    </>
  );
}
const show = (v) => (v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
function Rows({ table, call, onChange, setAsk }) {
  const [page, setPage] = useState(0);
  const [find, setFind] = useState('');
  const [r, setR] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(async () => { const x = await call('db.rows', { table, page, find }); if (x) setR(x); }, [call, table, page, find]);
  useEffect(() => { const t = setTimeout(load, find ? 300 : 0); return () => clearTimeout(t); }, [load, find]);
  if (!r) return <p className="muted">Loading</p>;
  return (
    <>
      <div className="bar"><Input value={find} onChange={(x) => { setFind(x); setPage(0); }} placeholder="Search this table" aria-label="Search this table" /><Btn icon={Plus} onClick={() => setEdit({})}>Add row</Btn></div>
      <div className="tablewrap data"><table><thead><tr><th><span className="sr">Edit</span></th>{r.columns.map((c) => <th key={c.name}>{c.name}</th>)}</tr></thead><tbody>{r.rows.map((x) => <tr key={x[r.pk]}><td><Btn icon={Pencil} tip="Edit row" onClick={() => setEdit(x)} /></td>{r.columns.map((c) => <td key={c.name}>{show(x[c.name]).slice(0, 80)}</td>)}</tr>)}</tbody></table></div>
      {!r.rows.length && <Empty>No rows.</Empty>}
      <div className="stepper">{page > 0 && <Btn onClick={() => setPage(page - 1)}>Previous 50</Btn>}{r.more && <Btn onClick={() => setPage(page + 1)}>Next 50</Btn>}</div>
      {edit && <RowDialog r={r} row={edit} table={table} call={call} setAsk={setAsk} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); onChange(); }} />}
    </>
  );
}
function RowDialog({ r, row, table, call, setAsk, onClose, onSaved }) {
  const isNew = row[r.pk] === undefined;
  const first = useMemo(() => Object.fromEntries(r.columns.map((c) => [c.name, isNew ? '' : show(row[c.name])])), [r, row, isNew]);
  const [v, set] = useState(first);
  const save = async () => {
    const values = {};
    for (const c of r.columns) { if (c.locked || v[c.name] === first[c.name]) continue; values[c.name] = v[c.name] === '' && (c.nullable || c.type !== 'text') ? null : v[c.name]; }
    if (await call('db.save', { table, id: isNew ? null : row[r.pk], values })) onSaved();
  };
  return (
    <Dialog wide title={isNew ? `Add to ${table.replace(/_/g, ' ')}` : `${table.replace(/_/g, ' ')} ${row[r.pk]}`} onClose={onClose} foot={<>{!isNew && <Btn kind="quiet" icon={Trash2} onClick={() => setAsk({ title: 'Delete this row?', body: 'Rows that depend on it are deleted too. This cannot be undone.', yes: 'Delete row', onYes: async () => { if (await call('db.delete', { table, id: row[r.pk] })) onSaved(); } })}>Delete</Btn>}<Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={save}>Save row</DoBtn></>}>
      <div className="form">{r.columns.map((c) => <Field key={c.name} label={c.name} tip={`${c.type}${c.nullable ? ', can be empty' : ''}`} wide={c.type === 'jsonb'}>{c.type === 'bool' && !c.locked ? <Select value={v[c.name]} onChange={(x) => set({ ...v, [c.name]: x ?? '' })} empty="Not set" options={[['true', 'true'], ['false', 'false']]} /> : c.type === 'jsonb' || v[c.name].length > 60 ? <Area rows={2} disabled={c.locked} value={v[c.name]} onChange={(x) => set({ ...v, [c.name]: x })} /> : <Input disabled={c.locked || (c.pk && !isNew)} placeholder={isNew && c.preset ? 'Filled in for you' : ''} value={v[c.name]} onChange={(x) => set({ ...v, [c.name]: x })} />}</Field>)}</div>
    </Dialog>
  );
}
function Sql({ call, onChange, setAsk }) {
  const [sql, set] = useState('SELECT nickname, class_id, role FROM users LIMIT 20');
  const [out, setOut] = useState(null);
  const go2 = async () => { const r = await call('db.sql', { sql }); if (r) { setOut(r); onChange(); } };
  const run = () => (/^\s*(select|with|explain|show)\b/i.test(sql) && !/\b(insert|update|delete|drop|alter|truncate|create)\b/i.test(sql) ? go2() : setAsk({ title: 'Run this change?', body: 'It works directly on the live data and cannot be undone. If any part fails, nothing is changed.', yes: 'Run it', onYes: go2 }));
  const cols = out?.rows[0] ? Object.keys(out.rows[0]) : [];
  return (
    <>
      <Area className="input sql" rows={6} value={sql} onChange={set} aria-label="SQL statement" spellCheck={false} />
      <div className="row-actions"><DoBtn kind="primary" run={async () => run()}>Run</DoBtn>{out && <span className="muted">{out.total ? `${out.total} rows` : `${out.changed} rows changed`}</span>}</div>
      {!!cols.length && <div className="tablewrap data"><table><thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{out.rows.map((x, i) => <tr key={i}>{cols.map((c) => <td key={c}>{show(x[c]).slice(0, 120)}</td>)}</tr>)}</tbody></table></div>}
    </>
  );
}
export { DayPick, RotateCcw };
