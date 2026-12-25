'use client';
// To-dos, free pages, notifications.
import { useState } from 'react';
import { Bell, CalendarClock, FileText, FolderOpen, GraduationCap, Megaphone, MessageCircle, Plus, Trash2, Users } from 'lucide-react';
import { go, useApp, useWorld } from './store.jsx';
import { Area, Btn, Check2, Course, Dialog, DoBtn, Empty, Field, Input, NoteEditor, Page, Seg, Select, Tabs, cx, useAsk } from './ui.jsx';
import { addDays, niceDate, relativeDay } from '../shared/schedule.js';
import { isMissed } from '../shared/planner.js';
import { Files } from './Files.jsx';
import { MissedBar, SessionRow } from './Study.jsx';

export const STATUS = [['todo', 'Not started'], ['doing', 'In progress'], ['hold', 'On hold'], ['done', 'Done']];

export function TodoAdd({ extra }) {
  const { act, t } = useApp();
  const [title, set] = useState('');
  const add = async (e) => {
    e.preventDefault();
    const v = title.trim();
    if (!v) return;
    set('');
    const r = await act('todo.save', { title: v, ...extra }, { now: (d) => ({ ...d, todos: [...d.todos, { id: 'new' + Date.now(), title: v, status: 'todo', due_date: null, course_id: null, note: '', ...extra }] }) });
    if (!r) set(v);
  };
  return <form className="quick" onSubmit={add}><input className="input" value={title} onChange={(e) => set(e.target.value)} placeholder={t('form.todo.title.hint')} aria-label={t('form.todo.title.label')} maxLength={300} enterKeyHint="done" /><Btn type="submit" icon={Plus} tip="Add to-do" /></form>;
}
export function TodoRow({ todo, w }) {
  const { act, today } = useApp();
  const [edit, setEdit] = useState(false);
  const late = todo.due_date && todo.due_date < today && todo.status !== 'done';
  const done = todo.status === 'done';
  const c = w.course.get(todo.course_id);
  const saved = typeof todo.id === 'number';
  return (
    <div className={cx('todo', done && 'done', c && 'c-' + c.color)}>
      <Check2 checked={done} disabled={!saved} aria-label={`Done: ${todo.title}`} onChange={(on) => act('todo.save', { id: todo.id, status: on ? 'done' : 'todo' }, { now: (d) => ({ ...d, todos: d.todos.map((x) => (x.id === todo.id ? { ...x, status: on ? 'done' : 'todo' } : x)) }) })} />
      <button type="button" className="todo-body" disabled={!saved} onClick={() => setEdit(true)}><span>{todo.title}</span><small>{[c && <Course key="c" c={c} />, todo.due_date && <span key="d" className={late ? 'late' : ''}>{relativeDay(todo.due_date, today)}</span>, todo.status === 'doing' && 'In progress', todo.status === 'hold' && 'On hold'].filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}</small></button>
      {edit && <TodoDialog todo={todo} onClose={() => setEdit(false)} />}
    </div>
  );
}
function TodoDialog({ todo, onClose }) {
  const { data, act } = useApp();
  const [v, set] = useState(todo);
  const up = (k) => (x) => set({ ...v, [k]: x });
  return (
    <Dialog title="Edit to-do" onClose={onClose} foot={<><DoBtn kind="quiet" icon={Trash2} run={async () => { if (await act('todo.delete', { id: todo.id }, { ok: 'Deleted' })) onClose(); }}>Delete</DoBtn><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={async () => { if (await act('todo.save', v)) onClose(); }}>Save</DoBtn></>}>
      <div className="form">
        <Field k="form.todo.title" wide><Input value={v.title} onChange={up('title')} /></Field>
        <Field label="Status" wide group><Seg value={v.status} onChange={up('status')} options={STATUS} /></Field>
        <Field k="form.todo.due_date"><Input type="date" value={v.due_date} onChange={up('due_date')} /></Field>
        <Field k="form.todo.course_id"><Select empty value={v.course_id} onChange={up('course_id')} options={data.courses.map((c) => [c.id, c.title])} /></Field>
        <Field k="form.todo.note" wide><Area value={v.note} onChange={up('note')} /></Field>
      </div>
    </Dialog>
  );
}
export function Todos() {
  const { data, t, today } = useApp();
  const w = useWorld();
  const groups = [['Late', (x) => x.status !== 'done' && x.status !== 'hold' && x.due_date && x.due_date < today], ['Today', (x) => x.status !== 'done' && x.status !== 'hold' && x.due_date === today], ['Later', (x) => x.status !== 'done' && x.status !== 'hold' && x.due_date > today], ['No date', (x) => x.status !== 'done' && x.status !== 'hold' && !x.due_date], ['On hold', (x) => x.status === 'hold'], ['Done', (x) => x.status === 'done']];
  return (
    <Page title={t('todos.title')} tip={t('todos.tip')}>
      <TodoAdd />
      {!data.todos.length && <Empty>Your list is empty. Add the first thing above.</Empty>}
      {groups.map(([name, f]) => { const l = data.todos.filter(f); return l.length ? <section className="group" key={name}><h2>{name} <span className="muted">{l.length}</span></h2><div className="list">{l.map((x) => <TodoRow key={x.id} todo={x} w={w} />)}</div></section> : null; })}
    </Page>
  );
}

export function Pages({ id, fileId }) {
  const { data, act, t } = useApp();
  const [find, setFind] = useState('');
  const [ask, setAsk] = useAsk();
  const w = useWorld();
  const page = data.pages.find((p) => String(p.id) === id);
  const files = id === 'files';
  const create = async () => { const r = await act('page.save', { title: '', body: '' }); if (r?.id) go('pages/' + r.id); };
  if (id && page) return <OnePage key={page.id} page={page} />;
  const list = data.pages.filter((p) => (p.title + p.body).toLowerCase().includes(find.toLowerCase()));
  return (
    <Page title={files ? t('files.title') : t('pages.title')} tip={files ? t('files.tip') : t('pages.tip')} actions={!files && <DoBtn kind="primary" icon={Plus} run={create}>New page</DoBtn>}>
      <Tabs label="Pages and files" value={files ? 'files' : 'pages'} onChange={(v) => go(v === 'files' ? 'pages/files' : 'pages')} options={[['pages', 'My pages', data.pages.length], ['files', t('files.title'), data.files.length]]} />
      {files && <Files openId={fileId} />}
      {!files && <>
      {data.pages.length > 5 && <Input value={find} onChange={setFind} placeholder="Search your pages" aria-label="Search your pages" />}
      {!data.pages.length && <Empty>No pages yet. Start one for formulas, a chapter summary or a group plan.</Empty>}
      <div className="cards">{list.map((p) => <a key={p.id} className={cx('card', w.course.get(p.course_id) && 'tinted c-' + w.course.get(p.course_id).color)} href={`#/pages/${p.id}`}><span className="card-top"><FileText size={18} aria-hidden /><Course c={w.course.get(p.course_id)} /></span><b>{p.title || 'Untitled'}</b><small>{p.body.replace(/[#*`>\-[\]]/g, '').trim().slice(0, 110)}</small></a>)}</div>
      </>}
      {ask}
    </Page>
  );
}
function OnePage({ page }) {
  const { data, act, t } = useApp();
  const [title, setTitle] = useState(page.title);
  const [ask, setAsk] = useAsk();
  const save = (p) => act('page.save', { id: page.id, title, body: page.body, course_id: page.course_id, ...p });
  return (
    <div className="page doc">
      <div className="doc-bar"><a href="#/pages">{t('pages.title')}</a><Select aria-label="Course" empty="No course" value={page.course_id} onChange={(course_id) => save({ course_id })} options={data.courses.map((c) => [c.id, c.title])} /><Btn icon={Trash2} tip="Delete page" onClick={() => setAsk({ title: 'Delete this page?', body: 'It cannot be brought back.', yes: 'Delete page', onYes: async () => { if (await act('page.delete', { id: page.id }, { ok: 'Page deleted' })) go('pages'); } })} /></div>
      <input className="doc-title" value={title} placeholder="Untitled" aria-label="Page title" onChange={(e) => setTitle(e.target.value)} onBlur={() => title !== page.title && save({ title })} maxLength={200} />
      <NoteEditor tall startOpen={!page.body} value={page.body} placeholder="Write anything. Use the buttons above for headings and checklists." onSave={(body) => save({ body })} />
      {ask}
    </div>
  );
}

const ICON = { upcoming: Bell, change: CalendarClock, new: CalendarClock, notice: Megaphone, group: Users, chat: MessageCircle, file: FolderOpen, study: GraduationCap };
/** Study sessions that belong in the notification window: today's and tomorrow's, unless their reminder is off. */
export const studyNotes = (data, today, time) => data.sessions.filter((s) => s.notify && !s.done && !s.missed && (s.date === today || s.date === addDays(today, 1)));
export const studyDue = (data, today, time) => studyNotes(data, today, time).filter((s) => s.date === today && s.start_time <= time && !isMissed(s, today, time));
export function Notifications() {
  const { data, act, t, today, time } = useApp();
  const w = useWorld();
  const plan = studyNotes(data, today, time);
  const unread = data.notifications.filter((n) => !n.read_at);
  const when = (s) => { const m = Math.round((Date.now() - new Date(s)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : niceDate(new Date(s).toISOString().slice(0, 10)); };
  const read = (p, f) => act('notif.read', p, { now: (d) => ({ ...d, notifications: d.notifications.map((n) => (f(n) ? { ...n, read_at: n.read_at || new Date().toISOString() } : n)) }) });
  return (
    <Page title={t('notifications.title')} actions={!!unread.length && <Btn onClick={() => read({ all: true }, () => true)}>Mark all read</Btn>}>
      {!data.push_devices && <p className="hintbar">Want these in your phone's notification bar? <a href="#/settings">Turn on reminders</a></p>}
      <MissedBar />
      {!!plan.length && <section className="group planned"><h2>{t('study.title')}</h2><div className="list">{plan.map((s) => <div key={s.id}><small className="muted">{relativeDay(s.date, today)}</small><SessionRow s={s} w={w} full /></div>)}</div></section>}
      {!data.notifications.length && <Empty>Nothing yet. Class changes and exam reminders will come here.</Empty>}
      <div className="list">
        {data.notifications.map((n) => {
          const I = ICON[n.type] || Bell;
          const c = w.course.get(w.item.get(n.item_id)?.course_id);
          return (
            <button type="button" key={n.id} className={cx('notif', !n.read_at && 'unread', c && 'tinted c-' + c.color)} onClick={() => { if (!n.read_at) read({ ids: [n.id] }, (x) => x.id === n.id); if (n.link) go(n.link); else if (n.item_id && n.item_date) go(`item/${n.item_id}/${n.item_date}`); }}>
              <I size={18} aria-hidden /><span><b>{n.title}</b>{n.body && <small>{n.body}</small>}</span><time>{when(n.created_at)}</time>
            </button>
          );
        })}
      </div>
    </Page>
  );
}
