'use client';
import { useEffect, useRef, useState } from 'react';
import { Bell, BookOpen, CalendarDays, ClipboardList, Ellipsis, FileText, GraduationCap, House, ListTodo, Megaphone, MessageCircle, NotebookPen, Settings as Cog, ShieldCheck, Users, WifiOff } from 'lucide-react';
import { Provider, crMode, go, store, useApp, useHash } from './store.jsx';
import { Btn, Dialog, Switch, Toast, Tooltips, cx } from './ui.jsx';
import { Auth, Enroll, InstallGate, Mark, useInstall } from './Auth.jsx';
import Home from './Home.jsx';
import Routine from './Routine.jsx';
import Courses, { Classes, CoursePage } from './Courses.jsx';
import Study from './Study.jsx';
import { Notifications, Pages, Todos, studyDue } from './Lists.jsx';
import { Announcements } from './Files.jsx';
import Chat, { ChatProvider, useChat } from './Chat.jsx';
import Groups from './Groups.jsx';
import { Focus, FocusChip, systemNote } from './Focus.jsx';
import SettingsPage from './Settings.jsx';
import Cr from './Cr.jsx';
import Super from './Super.jsx';
import { ItemDialog } from './Item.jsx';

export default function App() {
  return <Provider><Tooltips /><Gate /><Toast /></Provider>;
}

function Gate() {
  const { phase, data, refresh } = useApp();
  const i = useInstall();
  const [asked, setAsked] = useState(true);
  const [joining, setJoining] = useState(false);
  useEffect(() => { setAsked(!!store.get('install.asked')); if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js').catch(() => {}); }, []);
  const needsSem = phase === 'in' && !data.me.semester_id && data.me.role !== 'super';
  useEffect(() => { if (needsSem) setJoining(true); }, [needsSem]);
  if (phase === 'loading') return <div className="gate"><Mark /></div>;
  if (phase === 'nodb') return <div className="gate"><Mark /><h1>Connect a database</h1><p>The app is running, but it has nowhere to keep data yet. In your Vercel project, open Storage, create a Neon database, connect it, then redeploy.</p><Btn kind="primary big" onClick={() => location.reload()}>Check again</Btn></div>;
  if (phase === 'error') return <div className="gate"><Mark /><h1>Cannot reach the server</h1><p>Check your internet connection. If it is fine, wait a minute and try again.</p><Btn kind="primary big" onClick={() => refresh()}>Try again</Btn></div>;
  if (!asked && !i.standalone) return <InstallGate onDone={() => { store.set('install.asked', true); setAsked(true); }} />;
  if (phase === 'out') return <Auth />;
  if (joining) return <Enroll first onDone={() => { setJoining(false); location.hash = '#/'; }} />;
  return <WithChat />;
}
function WithChat() {
  const route = useHash();
  return <ChatProvider open={route[0] === 'chat'}><Shell route={route} /></ChatProvider>;
}
/** Rings when a study session starts while the app is open. */
function useStudyBell() {
  const { data, today, time, say } = useApp();
  useEffect(() => {
    const rung = store.get('rung') || {};
    for (const s of studyDue(data, today, time)) {
      const k = `${s.date} ${s.start_time} ${s.title}`;
      if (rung[k]) continue;
      store.set('rung', { ...Object.fromEntries(Object.entries(rung).filter(([x]) => x.startsWith(today))), [k]: 1 });
      say(`Study time: ${s.title}`);
      systemNote(s.title, 'It is time to study.', `/#/focus/${s.id}`, 'study');
      break;
    }
  }, [data, today, time, say]);
}

function Shell({ route }) {
  const { data, t, appName, stale, act, today, time } = useApp();
  const chat = useChat();
  useStudyBell();
  const [page = 'home', a, b, c] = route;
  const me = data.me;
  const main = useRef(null);
  const under = useRef('home'); // the screen behind an open entry
  const [more, setMore] = useState(false);
  const isItem = page === 'item' || page === 'focus';
  if (!isItem) under.current = route.join('/') || 'home';
  const shown = isItem ? under.current.split('/') : route.length ? route : ['home'];
  const [p, x, y] = shown;
  useEffect(() => { if (!isItem) main.current?.scrollTo(0, 0); setMore(false); }, [p, x]);
  const unread = data.notifications.filter((n) => !n.read_at).length + studyDue(data, today, time).length;
  const asks = data.groups.filter((g) => g.members.some((m) => (m.user_id === me.id && m.status === 'invited') || (g.leader_id === me.id && m.status === 'asked'))).length;
  const NAV = [['home', 'Home', House], ['routine', t('routine.title'), CalendarDays], ['courses', t('courses.title'), BookOpen], ['study', t('study.title'), GraduationCap], ['classes', t('classes.title'), NotebookPen], ['todos', t('todos.title'), ListTodo], ['pages', t('pages.title'), FileText], ['groups', t('groups.title'), Users, asks], ['chat', t('chat.title'), MessageCircle, chat.total], ['announcements', t('announcements.title'), Megaphone]];
  const staff = crMode(me);
  const setMode = (cr_mode) => { act('profile.save', { prefs: { cr_mode } }, { now: (d) => ({ ...d, me: { ...d.me, prefs: { ...d.me.prefs, cr_mode } } }) }); go(cr_mode ? (me.role === 'cr' ? 'cr' : 'super') : ''); };
  const mode = me.role !== 'student' && <Switch checked={staff} onChange={setMode}>{me.role === 'cr' ? 'CR mode' : 'SuperUser mode'}</Switch>;
  const ADMIN = !staff ? [] : [...(me.role === 'cr' || me.role === 'super' ? [['cr', t('cr.title'), ClipboardList]] : []), ...(me.role === 'super' ? [['super', t('super.title'), ShieldCheck]] : [])];
  const on = (id) => p === id || (id === 'courses' && p === 'course');
  const link = ([id, label, I, n]) => <a key={id} href={`#/${id === 'home' ? '' : id}`} aria-current={on(id) ? 'page' : undefined}><I size={19} strokeWidth={1.9} aria-hidden /><span>{label}</span>{n > 0 && <b className="count">{n}</b>}</a>;
  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      <nav className="side" aria-label="Main">
        <div className="brand"><Mark /><span>{appName}</span></div>
        <div className="side-links">{NAV.map(link)}</div>
        {mode && <div className="side-links admin">{mode}{ADMIN.map(link)}</div>}
        <div className="side-links end">{link(['notifications', t('notifications.title'), Bell, unread])}{link(['settings', me.nickname, Cog])}</div>
      </nav>
      <header className="topbar"><Mark /><b>{appName}</b><a className="btn icon" href="#/chat" aria-label={`${t('chat.title')}${chat.total ? `, ${chat.total} new` : ''}`}><MessageCircle size={20} aria-hidden />{!!chat.total && <b className="badge">{chat.total > 99 ? '99+' : chat.total}</b>}</a><a className="btn icon" href="#/notifications" aria-label={`${t('notifications.title')}${unread ? `, ${unread} unread` : ''}`}><Bell size={20} aria-hidden />{!!unread && <b className="badge">{unread > 99 ? '99+' : unread}</b>}</a></header>
      <main id="main" ref={main} tabIndex={-1} className={cx(p === 'home' && 'fitmain', p === 'chat' && 'fitmain chatmain')}>
        {stale && <p className="offline"><WifiOff size={16} aria-hidden /> Offline. This is what was saved at {new Date(stale).toLocaleString([], { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })}.</p>}
        {staff && me.role === 'super' && !me.semester_id && p !== 'home' && p !== 'super' && p !== 'cr' && <p className="hintbar">You have not joined a semester. <a href="#/settings">Join one</a> to see its routine as a student, or open the <a href="#/super">SuperUser dashboard</a>.</p>}
        {{
          home: <Home />, routine: <Routine view={x} />, courses: <Courses />, course: <CoursePage id={x} tab={y} />, study: <Study tab={x} />, classes: <Classes />, todos: <Todos />, pages: <Pages id={x} fileId={y} />, groups: <Groups key={x} id={x} extra={y} />, chat: <Chat id={x} />, announcements: <Announcements id={x} />, notifications: <Notifications />, settings: <SettingsPage />,
          cr: ADMIN.length ? <Cr tab={x} /> : <Home />, super: staff && me.role === 'super' ? <Super tab={x} /> : <Home />,
        }[p] || <Home />}
      </main>
      <nav className="tabbar" aria-label="Main">
        {NAV.slice(0, 4).map(link)}
        <button type="button" aria-expanded={more} aria-current={!NAV.slice(0, 4).some(([id]) => on(id)) ? 'page' : undefined} onClick={() => setMore(true)}><Ellipsis size={19} aria-hidden /><span>More</span></button>
      </nav>
      {more && <Dialog title="More" onClose={() => setMore(false)}>{mode && <div className="moremode">{mode}</div>}<div className="moremenu" onClick={() => setMore(false)}>{[...ADMIN, ...NAV.slice(4), ['notifications', t('notifications.title'), Bell], ['settings', t('settings.title'), Cog]].map(link)}</div></Dialog>}
      {page === 'focus' && a && <Focus key={a} id={a} onClose={() => go(under.current === 'home' ? '' : under.current)} />}
      {page !== 'focus' && <FocusChip />}
      {page === 'item' && a && b && <ItemDialog key={a + b} id={a} date={b} mode={c === 'plan' ? 'plan' : null} onClose={() => go(under.current === 'home' ? '' : under.current)} />}
    </div>
  );
}
export { cx };
