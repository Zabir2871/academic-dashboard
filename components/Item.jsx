'use client';
// One routine entry: reading it, editing it, moving it, adding it to a calendar, planning for it.
import { useMemo, useState } from 'react';
import { Apple, CalendarPlus, CalendarClock, Pencil, RotateCcw, Sparkles, Trash2, Users, X } from 'lucide-react';
import { canManage, go, store, useApp, useWorld } from './store.jsx';
import { Area, Btn, Check2, ColorPick, Confirm, Course, CrTag, CustomFields, CustomValues, DayPick, Dialog, DoBtn, DoneBox, Ext, Field, Input, NoteEditor, Prop, Seg, Select, Tag, cx } from './ui.jsx';
import { DAYS, addDays, diffDays, niceDate, overlaps, relativeDay, weekdayOf } from '../shared/schedule.js';
import { eventWorth, num, partOf, round1, scoreOf } from '../shared/marks.js';
import { ruleText } from './Marks.jsx';
import { googleUrl, makeIcs } from '../shared/calendar.js';

/** Opened from the address #/item/<id>/<date>. `src` is set when a CR opens it from the dashboard. */
export function ItemDialog({ id, date, mode, src, onClose, reload }) {
  const { data, act, today, t, say } = useApp();
  const w = useWorld(src);
  const [sub, setSub] = useState(mode || null);
  const item = w.item.get(Number(id));
  const o = useMemo(() => {
    if (!item) return null;
    const near = w.occ(addDays(date, -60), addDays(date, 60)).filter((x) => x.item_id === item.id);
    return near.find((x) => x.orig_date === date) || near.find((x) => x.date === date) || near[0];
  }, [w, item, date]);
  if (!item || !o) return <Dialog title="Not in your routine" onClose={onClose}><p>This entry was removed or moved to another course.</p></Dialog>;

  const mineItem = !!item.owner_id;
  const grp = item.group_id ? w.group.get(item.group_id) : null;
  const edit = mineItem || (item.group_id ? grp?.leader_id === data.me.id : canManage(data.me, item.semester_id));
  const myGroup = item.group_work && data.groups.find((g) => (g.item_id === item.id || (!g.item_id && g.course_id === item.course_id)) && g.members.some((m) => m.user_id === data.me.id && m.status === 'member'));
  const own = !src || w.src.notes; // a CR looking at another section has no notes of their own here
  const task = w.isTask(o);
  const res = w.results.get(o.key);
  const log = w.logs.get(o.key);
  const planned = data.me.study?.rules.find((r) => r.item_id === item.id);
  const done = async (action, payload, ok) => { const r = await act(action, payload, { ok }); if (r) await reload?.(); return r; };
  const c = o.course;
  const part = task && !mineItem && !grp && c ? partOf(item, w.partsOf(c.id)) : null;
  const worth = part && eventWorth(item, w.partsOf(c.id), w.src.items.filter((i) => i.course_id === c.id && !i.owner_id && i.repeat !== 'weekly'));

  if (sub === 'edit') return <ItemForm item={item} date={o.orig_date} src={src} personal={mineItem} group={grp} semesterId={item.semester_id} onClose={() => setSub(null)} onSaved={() => { reload?.(); onClose(); }} />;
  if (sub === 'move') return <MoveDialog o={o} w={w} onClose={() => setSub(null)} onDone={async (p) => { const r = await done('item.change', { item_id: item.id, date: o.orig_date, action: 'change', ...p }, 'Moved'); if (r) onClose(); }} />;
  if (sub === 'cancel') return <CancelDialog o={o} w={w} onClose={() => setSub(null)} onDone={async (p) => { const r = await done('item.change', { item_id: item.id, date: o.orig_date, action: 'cancel', ...p }, 'Cancelled'); if (r) setSub(null); }} />;
  if (sub === 'delete') return <DeleteDialog o={o} item={item} w={w} today={today} onClose={() => setSub(null)} onDone={async (p) => { const r = await done('item.delete', { id: item.id, ...p }, 'Removed'); if (r) onClose(); }} />;
  if (sub === 'calendar') return <CalendarDialog o={o} w={w} onClose={() => setSub(null)} />;
  if (sub === 'plan') return <PlanDialog o={o} w={w} rule={planned} onClose={() => setSub(null)} />;

  return (
    <Dialog title={w.name(o, true)} onClose={onClose} wide foot={edit && (
      <>
        <Btn icon={Pencil} onClick={() => setSub('edit')}>Edit</Btn>
        {o.cancelled || o.changed ? <DoBtn icon={RotateCcw} run={() => done('item.change', { item_id: item.id, date: o.orig_date, action: 'restore' }, 'Back to the usual time')}>Undo change</DoBtn> : null}
        {!o.cancelled && <Btn icon={CalendarClock} onClick={() => setSub('move')}>Move</Btn>}
        {!o.cancelled && !mineItem && !grp && <Btn icon={X} onClick={() => setSub('cancel')}>{`Cancel ${o.tag?.kind === 'class' ? 'class' : o.tag?.name || 'it'}`}</Btn>}
        <Btn icon={Trash2} kind="quiet" onClick={() => setSub('delete')}>Delete</Btn>
      </>
    )}>
      <div className="item-top">
        <Tag tag={o.tag} />
        <CrTag cr={w.crOf(item)} />
        {mineItem && <span className="muted">Only you can see this</span>}
        {grp && <a className="tag c-indigo" href={`#/groups/${grp.id}`}>Group {grp.number}</a>}
        {item.group_work && <span className="tag c-indigo"><Users size={13} aria-hidden />Group work{item.group_size ? `, up to ${item.group_size}` : ''}</span>}
        {o.cancelled && <span className="state red">Cancelled</span>}
        {o.changed && !o.cancelled && <span className="state amber">Moved from {niceDate(o.orig_date)}, {w.span(item.start_time, item.end_time)}</span>}
      </div>
      <dl className="props">
        <Prop label="When">{niceDate(o.date, { short: false })}, {w.span(o.start, o.end)} <span className="muted">({relativeDay(o.date, today).toLowerCase()})</span></Prop>
        <Prop label={t(`form.${mineItem ? 'personal' : 'routine'}.room.label`)}>{o.room}</Prop>
        <Prop label="Course">{c && <a className="courselink" href={`#/course/${c.id}`}><Course c={c} long /> <span>{c.code}</span></a>}{item.all_courses && 'All courses of the semester'}</Prop>
        <Prop label="Instructor">{c?.instructor}</Prop>
        <Prop label={t('form.routine.marks.label')}>{item.marks}</Prop>
        <Prop label={t('form.routine.part_id.label')}>{part && <>{part.name}, {round1(part.marks)} of the 100 marks. {part.keep ? (item.best_count ? `${ruleText(part)}.` : 'This one always counts.') : ''} {worth ? `It decides about ${worth}.` : ''}</>}</Prop>
        <Prop label={t('form.routine.chapter_ids.label')}>{item.chapter_ids.length ? <ul className="plain">{item.chapter_ids.map((x) => w.chapter.get(x)).filter(Boolean).map((x) => <li key={x.id}>{item.all_courses && <Course c={w.course.get(x.course_id)} />} {w.chapterName(x)}{(() => { const l = w.topicsIn(x.id).filter((y) => (item.topic_ids || []).includes(y.id)); return l.length ? <span className="muted">: {l.map((y) => y.title).join(', ')}</span> : null; })()}</li>)}</ul> : item.all_courses ? 'Everything in every course' : null}</Prop>
        <Prop label={t('form.routine.syllabus.label')}>{item.syllabus && <span className="pre">{item.syllabus}</span>}</Prop>
        <Prop label="Link">{item.link && <Ext href={item.link} />}</Prop>
        <CustomValues form={mineItem ? 'personal' : 'routine'} value={item.custom} />
        <Prop label="Note about the change">{o.change_note}</Prop>
        <Prop label={t('form.routine.details.label')}>{item.details && <span className="pre">{item.details}</span>}</Prop>
      </dl>
      {!o.cancelled && o.date >= today && (
        <div className="row-actions">
          <Btn icon={CalendarPlus} onClick={() => setSub('calendar')}>Add to calendar</Btn>
          {item.group_work && own && <Btn icon={Users} onClick={() => go(myGroup ? `groups/${myGroup.id}` : `groups/for/${item.id}`)}>{myGroup ? `Open Group ${myGroup.number}` : 'Find or make a group'}</Btn>}
          {task && own && !grp && <Btn icon={Sparkles} kind={planned ? '' : 'primary'} onClick={() => setSub('plan')}>{planned ? 'Change study plan' : 'Plan study time'}</Btn>}
        </div>
      )}
      {!task && own && !o.cancelled && o.date <= today && <div className="attend"><DoneBox o={o} w={w} /><span>{o.tag?.kind === 'class' ? 'I attended this class' : 'Done'}</span></div>}
      {task && own && <ResultRow key={o.key} o={o} res={res} act={act} counted={!!part} />}
      {!task && own && o.date <= today && (
        <>
          {!mineItem && <TopicRow o={o} log={log} w={w} edit={edit} save={(p) => done('log.save', { item_id: item.id, date: o.orig_date, ...p }, 'Topic saved')} />}
          <Field k="form.note.body" group><NoteEditor key={o.key} value={w.notes.get(o.key)?.body} placeholder={t('form.note.body.hint')} onSave={(body) => act('note.save', { item_id: item.id, date: o.orig_date, body })} /></Field>
        </>
      )}
      {!task && own && o.date > today && o.tag?.kind === 'class' && <p className="muted small">After this class you can write what was taught here.</p>}
      {!own && !task && o.date <= today && <TopicRow o={o} log={log} w={w} edit={edit} save={(p) => done('log.save', { item_id: item.id, date: o.orig_date, ...p }, 'Topic saved')} />}
    </Dialog>
  );
}

function ResultRow({ o, res, act, counted }) {
  const first = scoreOf(res, o.item);
  const [marks, setMarks] = useState(res?.marks || '');
  const [of, setOf] = useState(String(first.total ?? ''));
  const { data } = useApp();
  const too = num(marks) !== null && num(of) !== null && num(marks) > num(of);
  const save = (p) => act('result.save', { item_id: o.item_id, date: o.orig_date, done: !!res?.done, marks, out_of: num(of) === num(o.item.marks) ? '' : of, ...p });
  const leave = () => { if (too || (marks === (res?.marks || '') && of === String(first.total ?? ''))) return; save(marks.trim() ? { done: true } : {}); };
  return (
    <div className="result">
      <Check2 checked={res?.done} onChange={(done) => save({ done })}>{o.tag.kind === 'deadline' ? 'Submitted' : 'Finished'}</Check2>
      <label className="inline">Marks I got <input className="input tiny" value={marks} inputMode="decimal" onChange={(e) => setMarks(e.target.value)} onBlur={leave} /></label><label className="inline">out of <input className="input tiny" value={of} inputMode="decimal" onChange={(e) => setOf(e.target.value)} onBlur={leave} /></label>
      {too && <span className="late">More than the total</span>}
      {counted && data.courses.some((c) => c.id === o.course_id) && <a href={`#/marks/${o.course_id}`}>See where I stand</a>}
    </div>
  );
}
export function TopicRow({ o, log, w, edit, save }) {
  const [topic, setTopic] = useState(log?.topic || '');
  const [ch, setCh] = useState(log?.chapter_id ?? null);
  const chapters = w.src.chapters.filter((c) => c.course_id === o.course_id);
  if (!edit) return log ? <dl className="props"><Prop label="Topic taught">{[w.chapter.get(log.chapter_id)?.title, log.topic].filter(Boolean).join(': ')}</Prop></dl> : null;
  const dirty = topic !== (log?.topic || '') || ch !== (log?.chapter_id ?? null);
  return (
    <div className="topic">
      <Field k="form.note.topic"><Input value={topic} onChange={setTopic} /></Field>
      {!!chapters.length && <Field label="Chapter" tip="Links this class to the syllabus."><Select value={ch} onChange={setCh} empty="Not linked" options={chapters.map((c) => [c.id, w.chapterName(c)])} /></Field>}
      {dirty && <DoBtn kind="primary" run={() => save({ topic, chapter_id: ch })}>Save topic</DoBtn>}
    </div>
  );
}

function MoveDialog({ o, w, onClose, onDone }) {
  const [v, set] = useState({ new_date: o.date, new_start: o.start, new_end: o.end, new_room: o.room, note: o.change_note });
  const up = (k) => (x) => set({ ...v, [k]: x });
  const clash = w.occ(v.new_date || o.date, v.new_date || o.date).filter((x) => x.item_id !== o.item_id && !x.cancelled && overlaps({ date: v.new_date, start: v.new_start, end: v.new_end }, x));
  return (
    <Dialog title={`Move ${w.name(o)} on ${niceDate(o.orig_date)}`} onClose={onClose} foot={<><Btn onClick={onClose}>Back</Btn><DoBtn kind="primary" run={() => onDone(v)}>Move it</DoBtn></>}>
      <p className="muted">Only this one date changes. {o.personal ? '' : 'Students get a notification.'}</p>
      <div className="form">
        <Field label="New date" wide><Input type="date" value={v.new_date} onChange={up('new_date')} /></Field>
        <Field label="Starts"><Input type="time" value={v.new_start} onChange={up('new_start')} /></Field>
        <Field label="Ends"><Input type="time" value={v.new_end} onChange={up('new_end')} /></Field>
        <Field label="Room"><Input value={v.new_room} onChange={up('new_room')} /></Field>
        <Field label="Reason" tip="Added to the notification."><Input value={v.note} onChange={up('note')} placeholder="Optional" /></Field>
      </div>
      <Clash list={clash} w={w} />
    </Dialog>
  );
}
function CancelDialog({ o, w, onClose, onDone }) {
  const [note, set] = useState('');
  return (
    <Dialog title={`Cancel ${w.name(o)} on ${niceDate(o.date)}?`} onClose={onClose} foot={<><Btn onClick={onClose}>Back</Btn><DoBtn kind="danger" run={() => onDone({ note })}>Cancel it</DoBtn></>}>
      <p className="muted">Only this date is cancelled, and it stays visible with a line through it. Students get a notification. You can undo it.</p>
      <Field label="Reason" tip="Added to the notification."><Input value={note} onChange={set} placeholder="e.g. The instructor is away" /></Field>
    </Dialog>
  );
}
function DeleteDialog({ o, item, w, today, onClose, onDone }) {
  const weekly = item.repeat === 'weekly';
  const [how, set] = useState('end');
  return (
    <Dialog title={`Delete ${w.name(o)}?`} onClose={onClose} foot={<><Btn onClick={onClose}>Back</Btn><DoBtn kind="danger" run={() => onDone(weekly && how === 'end' ? { from_date: o.orig_date > today ? o.orig_date : today } : {})}>{weekly && how === 'end' ? 'End this class' : 'Delete it'}</DoBtn></>}>
      {weekly ? (
        <div className="choices">
          <label><input type="radio" name="how" checked={how === 'end'} onChange={() => set('end')} /><span><b>End it from {niceDate(o.orig_date > today ? o.orig_date : today)}</b>Past classes stay, with everyone's notes.</span></label>
          <label><input type="radio" name="how" checked={how === 'all'} onChange={() => set('all')} /><span><b>Delete every {DAYS[item.weekday]} class</b>Removes past classes and all notes written for them. This cannot be undone.</span></label>
        </div>
      ) : <p>{item.owner_id ? 'This removes it from your routine.' : 'This removes it for everyone, with their marks and notes.'} It cannot be undone.</p>}
    </Dialog>
  );
}
const Clash = ({ list, w }) => (list.length ? <p className="warn" role="status">Same time as {list.slice(0, 3).map((x) => `${w.name(x)} (${niceDate(x.date)}, ${w.span(x.start, x.end)})`).join('; ')}. You can still save.</p> : null);

export function CalendarDialog({ o, w, onClose }) {
  const { data } = useApp();
  const tz = data.app.tz;
  const weekly = o.item.repeat === 'weekly';
  const [v, set] = useState({ title: w.name(o, true), remind: w.isTask(o) ? 1440 : 30, all: false });
  const sem = data.semesters.find((s) => s.id === o.item.semester_id);
  const ev = { uid: `i${o.item_id}-${o.orig_date}`, title: v.title, date: o.date, start: o.start, end: o.end, room: o.room, details: [o.course?.title, o.course?.instructor, o.item.details].filter(Boolean).join('\n'), weekly: weekly && v.all, until: o.item.until_date || sem?.end_date, alarms: [v.remind] };
  const apple = () => {
    const url = URL.createObjectURL(new Blob([makeIcs([ev], { name: data.app.name, tz })], { type: 'text/calendar' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'reminder.ics' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
  };
  return (
    <Dialog title="Add to calendar" onClose={onClose}>
      <div className="form">
        <Field label="Title" wide tip="How it will appear in your calendar."><Input value={v.title} onChange={(title) => set({ ...v, title })} /></Field>
        <Field label="Remind me" wide tip="Apple Calendar uses this. Google uses the default reminder from your own Google Calendar settings, and you can change it on the page that opens."><Select value={v.remind} onChange={(remind) => set({ ...v, remind: Number(remind) })} options={[[10, '10 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [180, '3 hours before'], [1440, '1 day before'], [2880, '2 days before']]} /></Field>
        {weekly && <div className="field wide"><Check2 checked={v.all} onChange={(all) => set({ ...v, all })}>Repeat every {DAYS[weekdayOf(o.date)]}</Check2></div>}
      </div>
      <div className="row-actions">
        <a className="btn primary" href={googleUrl(ev, tz)} target="_blank" rel="noopener noreferrer"><CalendarPlus size={17} aria-hidden />Google Calendar</a>
        <Btn icon={Apple} onClick={apple}>Apple Calendar</Btn>
      </div>
      <p className="muted small">To keep the whole routine in your calendar, use the calendar link in <a href="#/settings">Settings</a>.</p>
    </Dialog>
  );
}

function PlanDialog({ o, w, rule, onClose }) {
  const { act, today } = useApp();
  const left = diffDays(today, o.date);
  const [v, set] = useState({ notify: rule?.notify !== false, lead: rule?.lead || Math.max(1, Math.min(4, left)), minutes: rule?.minutes || 60, ramp: rule?.ramp ?? true });
  const save = async (extra = {}) => { const r = await act('study.plan_event', { item_id: o.item_id, label: w.name(o), ...v, ...extra }, { ok: extra.remove ? 'Plan removed' : 'Study time added to your week' }); if (r) { onClose(); if (!extra.remove) go('study'); } };
  return (
    <Dialog title={`Study plan for ${w.name(o)}`} onClose={onClose} foot={<>{rule && <DoBtn kind="quiet" run={() => save({ remove: true })}>Remove plan</DoBtn>}<Btn onClick={onClose}>Back</Btn><DoBtn kind="primary" run={() => save()}>{rule ? 'Save plan' : 'Make the plan'}</DoBtn></>}>
      <p>{left <= 0 ? 'It is today.' : `${left} ${left === 1 ? 'day' : 'days'} left.`} The planner puts these sessions into your free study hours, around classes and your own routine.</p>
      <div className="form">
        <Field label="Start this many days before"><Input type="number" min={1} max={45} value={v.lead} onChange={(x) => set({ ...v, lead: x })} /></Field>
        <Field label="Minutes a day"><Input type="number" min={5} step={5} value={v.minutes} onChange={(x) => set({ ...v, minutes: x })} /></Field>
        <div className="field wide"><Check2 checked={v.ramp} onChange={(ramp) => set({ ...v, ramp })}>Start light and do more each day</Check2></div>
        <div className="field wide"><Check2 checked={v.notify} onChange={(notify) => set({ ...v, notify })}>Remind me about these sessions</Check2></div>
      </div>
      {(o.item.chapter_ids.length > 0 || o.item.syllabus || o.item.all_courses) && <p className="muted small">The whole syllabus is shared out over these days. The last day is for revision.</p>}
      {v.lead > left && left > 0 && <p className="muted small">Only {left} {left === 1 ? 'day is' : 'days are'} left, so the plan starts today.</p>}
    </Dialog>
  );
}

/** The dialog for adding or editing anything in a routine. The SuperUser controls its fields and words. */
export function ItemForm({ item, date, personal: own, group, semesterId, src, preset = {}, onClose, onSaved }) {
  const personal = own || !!group; // group entries use the short form
  const { data, act, today, t } = useApp();
  const w = useWorld(src);
  const form = personal ? 'personal' : 'routine';
  const k = (f) => `form.${form}.${f}`;
  const rules = data.app.form_rules[form] || {};
  const sem = data.semesters.find((s) => s.id === semesterId);
  const tags = group ? data.tags.filter((x) => !x.owner_id && x.kind !== 'class') : personal ? [...data.tags.filter((x) => x.owner_id), ...data.tags.filter((x) => !x.owner_id)] : data.tags.filter((x) => !x.owner_id);
  const past = item?.repeat === 'weekly' && !!w.occ(addDays(today, -200), addDays(today, -1)).find((x) => x.item_id === item.id);
  const [v, set] = useState(() => item ? { ...item, weekdays: item.weekday === null ? [] : [item.weekday] } : {
    tag_id: (group ? tags.find((x) => x.name === 'Group') || tags[0] : personal ? data.tags.find((x) => x.owner_id) || tags.find((x) => x.kind === 'other') : tags.find((x) => x.kind === 'class'))?.id ?? tags[0]?.id, course_id: group?.course_id ?? null, repeat: 'once', weekdays: [], date: date || today, start_time: '', end_time: '', room: '', chapter_ids: [], topic_ids: [], part_id: null, best_count: true, custom: {}, all_courses: false, group_work: false, group_size: '', syllabus: '', ...preset,
  });
  const [scope, setScope] = useState(past ? 'from' : 'all');
  const [from, setFrom] = useState(date && date > today ? date : today);
  const [more, setMore] = useState(!!item);
  const [quiet, setQuiet] = useState(() => !!store.get('cr.quiet')); // remembered, so entering a whole routine does not send a dozen notices
  const [newTag, setNewTag] = useState(false);
  const [error, setError] = useState('');
  const up = (f) => (x) => { setError(''); set((s) => ({ ...s, [f]: x })); };
  const shown = (f) => !rules[f]?.hidden;
  const req = (f) => !!rules[f]?.required;
  const tag = data.tags.find((x) => x.id === v.tag_id);
  const chapters = w.src.chapters.filter((c) => v.all_courses || c.course_id === v.course_id);
  const courses = w.src.courses;
  const task = tag?.kind === 'exam' || tag?.kind === 'deadline';
  const parts = !personal && task && v.course_id ? w.partsOf(v.course_id).filter((p) => p.kind !== 'attendance') : [];
  const auto = parts.length ? partOf({ ...v, part_id: null }, parts) : null;
  const part = parts.find((p) => p.id === v.part_id) || auto;
  const inFinals = !sem?.finals_from || !v.date || (v.date >= sem.finals_from && v.date <= (sem.finals_until || sem.finals_from));

  const pickTag = (id) => {
    const n = data.tags.find((x) => x.id === id);
    const viva = !personal && n.name.toLowerCase() === 'viva';
    set((s) => ({ ...s, tag_id: id, ...(viva && !item ? { all_courses: true, course_id: null, chapter_ids: [], topic_ids: [], part_id: null, date: sem?.finals_from && sem.finals_from >= today ? sem.finals_from : s.date } : { all_courses: n.kind === 'exam' ? s.all_courses : false }), repeat: item ? s.repeat : n.kind === 'class' ? 'weekly' : n.kind === 'exam' || n.kind === 'deadline' ? 'once' : s.repeat }));
  };
  const clash = useMemo(() => {
    if (!v.start_time || !v.end_time || v.start_time >= v.end_time) return [];
    const days = v.repeat === 'weekly' ? v.weekdays.map((d) => addDays(today, (d - weekdayOf(today) + 7) % 7)) : v.date ? [v.date] : [];
    const isCore = (c) => !c || c.kind === 'core';
    return days.flatMap((d) => w.occ(d, d).filter((x) => x.item_id !== item?.id && !x.cancelled && (personal || isCore(x.course) || isCore(w.course.get(v.course_id)) || x.course_id === v.course_id || x.room === v.room) && overlaps({ date: d, start: v.start_time, end: v.end_time }, x)));
  }, [v, w, today, item, personal]);

  const save = async () => {
    const r = await act('item.save', { ...v, personal: personal && !group, group_id: group?.id, semester_id: semesterId, id: item?.id, apply_from: past && scope === 'from' && v.repeat === 'weekly' ? from : null, quiet }, { silent: true });
    if (r?.error) { setError(r.error); return; }
    if (r) onSaved(r);
  };
  const extras = ['chapter_ids', ...(personal ? [] : ['syllabus']), 'marks', 'link', 'details', 'from_date', 'until_date'].filter((f) => shown(f) && (f !== 'chapter_ids' || chapters.length) && (f !== 'syllabus' || tag?.kind === 'exam') && (!/_date$/.test(f) || v.repeat === 'weekly'));
  const hasCustom = data.fields.some((f) => f.form === form && (!f.tag_ids.length || f.tag_ids.includes(v.tag_id)));
  const open = more || extras.some(req);

  return (
    <Dialog wide title={item ? `Edit ${w.name({ ...item, course: w.course.get(item.course_id), tag: data.tags.find((x) => x.id === item.tag_id) })}` : group ? `Add for Group ${group.number}` : personal ? 'Add to my routine' : 'Add to the routine'} onClose={onClose}
      foot={<>{!personal && <span className="foot-left"><Check2 checked={!quiet} onChange={(x) => { setQuiet(!x); store.set('cr.quiet', !x); }} tip="Everyone who has this course gets a notification.">Notify students</Check2></span>}<Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={save}>{item ? 'Save changes' : 'Add it'}</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form">
        <Field k={k('tag_id')} wide group>
          <div className="tagpick">
            {tags.map((x) => <button type="button" key={x.id} className={cx('tag', 'c-' + x.color)} aria-pressed={x.id === v.tag_id} onClick={() => pickTag(x.id)}>{x.name}</button>)}
            {personal && !group && <button type="button" className="tag add" onClick={() => setNewTag(true)}>New tag</button>}
          </div>
        </Field>
        {!group && <Field k={k('course_id')} wide={!shown('title')}><Select value={v.all_courses ? 'all' : v.course_id} empty onChange={(id) => { if (id === 'all') { set((s) => ({ ...s, all_courses: true, course_id: null, chapter_ids: [], topic_ids: [], part_id: null })); return; } const c = w.course.get(id); set((s) => ({ ...s, all_courses: false, course_id: id, chapter_ids: [], topic_ids: [], part_id: null, room: s.room || c?.room || '' })); }} options={[...(!personal && tag?.kind === 'exam' ? [['all', 'All courses (one exam for every course)']] : []), ...courses.map((c) => [c.id, [c.code, c.title].filter(Boolean).join(' ')])]} /></Field>}
        {shown('title') && <Field k={k('title')} need={req('title')}><Input value={v.title} onChange={up('title')} maxLength={160} /></Field>}
        {!personal && tag?.groupable && <Field k={k('group_work')} group roomy><Seg value={!!v.group_work} onChange={up('group_work')} options={[[false, 'Single'], [true, 'Group']]} /></Field>}
        {!personal && tag?.groupable && v.group_work && <Field k={k('group_size')}><Input type="number" min={2} max={60} value={v.group_size} onChange={up('group_size')} /></Field>}
        <Field k={k('repeat')} group roomy><Seg value={v.repeat} onChange={up('repeat')} options={[['weekly', 'Every week'], ['once', 'Once']]} /></Field>
        {v.repeat === 'weekly' ? <Field k={k('weekdays')} group roomy><DayPick value={v.weekdays} onChange={up('weekdays')} single={!!item} start={data.app.week_start} /></Field> : <Field k={k('date')} need><Input type="date" value={v.date} onChange={up('date')} /></Field>}
        <Field k={k('start_time')} need={v.repeat === 'weekly' || req('start_time')}><Input type="time" value={v.start_time} onChange={up('start_time')} /></Field>
        <Field k={k('end_time')} need={v.repeat === 'weekly' || req('end_time')}><Input type="time" value={v.end_time} onChange={up('end_time')} /></Field>
        {shown('room') && <Field k={k('room')} need={req('room')} wide><Input value={v.room} onChange={up('room')} maxLength={80} /></Field>}
        {!!parts.length && shown('part_id') && <Field k={k('part_id')}><Select value={v.part_id} onChange={up('part_id')} empty={auto ? `${auto.name} (from the tag)` : 'Not in the outline'} options={parts.map((p) => [p.id, `${p.name}, ${round1(p.marks)} marks`])} /></Field>}
        {!!parts.length && part && part.kind !== 'final' && shown('best_count') && <Field k={k('best_count')} group>{part.keep ? <Check2 checked={v.best_count !== false} onChange={up('best_count')}>{ruleText(part)}</Check2> : <p className="muted small">{part.name} has no best count rule in the course outline, so this one always counts.</p>}</Field>}
        {hasCustom && <CustomFields form={form} tagId={v.tag_id} value={v.custom} onChange={up('custom')} />}
        {past && v.repeat === 'weekly' && (
          <Field k={k('apply_from')} wide group>
            <div className="apply"><Seg value={scope} onChange={setScope} options={[['from', 'A date'], ['all', 'The beginning', 'Use this to fix a mistake. Past classes change too.']]} />{scope === 'from' && <Input type="date" value={from} min={item.from_date || undefined} onChange={setFrom} aria-label="Change from this date" />}</div>
          </Field>
        )}
        {!open && !!extras.length && <div className="field wide"><button type="button" className="linkish" onClick={() => setMore(true)}>Add {extras.slice(0, 3).map((f) => t(k(f) + '.label').toLowerCase()).join(', ')} or more</button></div>}
        {open && <>
          {extras.includes('chapter_ids') && <Field k={k('chapter_ids')} wide group><div className="chapterpick">{chapters.map((c) => { const on = v.chapter_ids.includes(c.id); const tp = w.topicsIn(c.id); return <div key={c.id} className={on && tp.length ? 'withtopics' : ''}><Check2 checked={on} onChange={(yes) => set((s) => ({ ...s, chapter_ids: yes ? [...s.chapter_ids, c.id] : s.chapter_ids.filter((x) => x !== c.id), topic_ids: (s.topic_ids || []).filter((x) => yes || !tp.some((y) => y.id === x)) }))}>{v.all_courses && <Course c={w.course.get(c.course_id)} />} {w.chapterName(c)}</Check2>{on && !!tp.length && <div className="pc-topics" role="group" aria-label={`${t(k('topic_ids') + '.label')}: ${c.title}`}>{tp.map((y) => { const yes = (v.topic_ids || []).includes(y.id); return <button type="button" key={y.id} aria-pressed={yes} onClick={() => up('topic_ids')(yes ? v.topic_ids.filter((x) => x !== y.id) : [...(v.topic_ids || []), y.id])}>{y.title}</button>; })}</div>}</div>; })}</div>{!personal && v.chapter_ids.some((x) => w.topicsIn(x).length) && <p className="muted small">{t(k('topic_ids') + '.tip')}</p>}{v.all_courses && !v.chapter_ids.length && <p className="muted small">Nothing ticked means everything in every course.</p>}</Field>}
          {extras.includes('syllabus') && <Field k={k('syllabus')} wide><Area value={v.syllabus} onChange={up('syllabus')} /></Field>}
          {extras.includes('marks') && <Field k={k('marks')} need={req('marks')}><Input value={v.marks} onChange={up('marks')} /></Field>}
          {extras.includes('link') && <Field k={k('link')} need={req('link')}><Input type="url" value={v.link} onChange={up('link')} /></Field>}
          {extras.includes('from_date') && <Field k={k('from_date')}><Input type="date" value={v.from_date} onChange={up('from_date')} /></Field>}
          {extras.includes('until_date') && <Field k={k('until_date')}><Input type="date" value={v.until_date} onChange={up('until_date')} /></Field>}
          {extras.includes('details') && <Field k={k('details')} need={req('details')} wide><Area value={v.details} onChange={up('details')} /></Field>}
        </>}
      </div>
      {v.all_courses && !inFinals && <p className="warn">This is outside finals week ({niceDate(sem.finals_from)} to {niceDate(sem.finals_until || sem.finals_from)}). You can still save.</p>}
      {v.all_courses && !sem?.finals_from && <p className="muted small">Finals week is not set yet. You can set it under Dates in the CR dashboard.</p>}
      <Clash list={clash} w={w} />
      {newTag && <TagDialog onClose={() => setNewTag(false)} onSaved={(id) => { setNewTag(false); set((s) => ({ ...s, tag_id: id })); }} />}
    </Dialog>
  );
}

/** Personal tag (student) or official tag (SuperUser, with `official`). */
export function TagDialog({ tag, official, onClose, onSaved }) {
  const { act } = useApp();
  const [v, set] = useState({ name: tag?.name || '', color: tag?.color || 'blue', kind: tag?.kind || 'other', remind: (tag?.remind_days || []).join(', '), groupable: !!tag?.groupable });
  const save = async () => {
    const r = await act(official ? 'tag.save' : 'mytag.save', { id: tag?.id, name: v.name, color: v.color, kind: v.kind, groupable: v.groupable, remind_days: v.remind.split(/[^0-9]+/).filter(Boolean).map(Number) }, { ok: 'Tag saved' });
    if (r) onSaved(r.id);
  };
  const kinds = [['other', 'Anything else'], ['exam', 'Exam: plan study time before it'], ['deadline', 'Deadline: plan work time before it']];
  if (official) kinds.unshift(['class', 'Class: students can write notes']);
  return (
    <Dialog title={tag ? `Edit ${tag.name}` : 'New tag'} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={save}>Save tag</DoBtn></>}>
      <div className="form">
        <Field label="Name" wide><Input value={v.name} onChange={(name) => set({ ...v, name })} placeholder="e.g. Tuition" maxLength={30} autoFocus /></Field>
        <Field label="Colour" wide group><ColorPick value={v.color} onChange={(color) => set({ ...v, color })} /></Field>
        <Field label="Treat it as" wide tip="Decides what the study planner and the notes do with it."><Select value={v.kind} onChange={(kind) => set({ ...v, kind })} options={kinds} /></Field>
        <Field label="Remind this many days before" wide tip="Separate days with commas. Leave it empty for no reminders."><Input value={v.remind} onChange={(remind) => set({ ...v, remind })} placeholder="e.g. 7, 3, 1" /></Field>
        {official && <div className="field wide"><Check2 checked={v.groupable} onChange={(groupable) => set({ ...v, groupable })}>Can be group work (the CR picks single or group)</Check2></div>}
      </div>
      <p><Tag tag={{ color: v.color, name: v.name || 'Preview' }} /></p>
    </Dialog>
  );
}
export { Confirm };
