'use client';
import { useEffect, useState } from 'react';
import { Bell, CalendarPlus, Copy, Download, LogOut, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { rpc, store, useApp } from './store.jsx';
import { Btn, Dialog, DoBtn, Field, Input, Page, Seg, Switch, Tag, cx, useAsk } from './ui.jsx';
import { InstallSteps, useInstall, Enroll } from './Auth.jsx';
import { TagDialog } from './Item.jsx';

export const THEMES = [['board', 'Chalkboard'], ['plain', 'Plain'], ['ink', 'Ink blue'], ['bloom', 'Krishnachura'], ['night', 'Night']];

const toKey = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
export function usePush() {
  const { act, say, data } = useApp();
  const [on, setOn] = useState(null);
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  useEffect(() => { if (supported) navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setOn(!!s && Notification.permission === 'granted' && data.push_devices > 0)).catch(() => setOn(false)); }, [supported, data.push_devices]);
  const enable = async () => {
    try {
      if ((await Notification.requestPermission()) !== 'granted') { say('Your phone is blocking notifications for this app. Allow them in the browser or app settings, then try again.', true); return false; }
      const reg = await navigator.serviceWorker.ready;
      const { result } = await rpc('push.key');
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(result.key) });
      if (!(await act('push.on', { sub: sub.toJSON() }))) return false;
      setOn(true);
      await act('push.test', {}, { ok: 'Reminders are on. A test is on its way.' });
      return true;
    } catch (e) { say(e.message?.includes('push service') ? 'The notification service did not answer. Check your connection and try again.' : `Could not turn on reminders: ${e.message}`, true); return false; }
  };
  const disable = async () => { const reg = await navigator.serviceWorker.ready; const s = await reg.pushManager.getSubscription(); if (s) { await act('push.off', { endpoint: s.endpoint }, { ok: 'Reminders are off on this device' }); await s.unsubscribe(); } setOn(false); };
  return { supported, on, enable, disable };
}

export default function Settings() {
  const { data, act, t, say, signedOut, appName } = useApp();
  const me = data.me;
  const i = useInstall();
  const push = usePush();
  const [dlg, setDlg] = useState(null);
  const [ask, setAsk] = useAsk();
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(location.origin), []);
  const feed = `${origin}/api/calendar/${me.cal_token}.ics`;
  const sem = data.semesters.find((s) => s.id === me.semester_id);
  const pref = (p) => act('profile.save', { prefs: p }, { now: (d) => ({ ...d, me: { ...d.me, prefs: { ...d.me.prefs, ...p } } }) });
  const mine = data.tags.filter((x) => x.owner_id);
  const copy = async () => { try { await navigator.clipboard.writeText(feed); say('Link copied'); } catch { say('Could not copy. Press and hold the link to copy it.', true); } };
  const out = async () => { try { const reg = await navigator.serviceWorker?.getRegistration(); const s = await reg?.pushManager.getSubscription(); if (s) { await rpc('push.off', { endpoint: s.endpoint }).catch(() => {}); await s.unsubscribe(); } } catch {} await rpc('logout').catch(() => {}); location.hash = ''; await signedOut(); };
  return (
    <Page title={t('settings.title')}>
      <div className="settings">
        <section><h2>You</h2>
          <p><b>{me.name}</b><br /><span className="muted">Class ID {me.class_id}{me.role === 'cr' && ', CR'}{me.role === 'super' && ', SuperUser'}</span></p>
          <div className="row-actions"><Btn icon={Pencil} onClick={() => setDlg('name')}>Edit name</Btn><Btn onClick={() => setDlg('pw')}>Change password</Btn><DoBtn icon={LogOut} run={out}>Sign out</DoBtn></div>
        </section>
        {me.role !== 'student' && <section><h2>{me.role === 'cr' ? 'CR mode' : 'SuperUser mode'}</h2><Switch checked={me.prefs.cr_mode !== false} onChange={(cr_mode) => pref({ cr_mode })}>{me.role === 'cr' ? 'Show the CR dashboard and editing buttons' : 'Show the dashboards and editing buttons'}</Switch><p className="muted small">Turn it off to use the app as a student, with only your own courses and study plan.</p></section>}
        <section><h2>Semester and courses</h2>
          <p>{sem ? sem.title : 'Not chosen yet'}{!!data.courses.length && <><br /><span className="muted">{data.courses.map((c) => c.short || c.title).join(', ')}</span></>}</p>
          <Btn onClick={() => setDlg('enroll')}>Change semester, major or minor</Btn>
        </section>
        <section><h2>Reminders on this device</h2>
          {!push.supported ? <p className="muted">{i.ios && !i.standalone ? 'On an iPhone or iPad, first add the app to your Home Screen, then open it from there and turn reminders on.' : 'This browser cannot show notifications.'}</p> : <>
            <p className="muted">Class changes arrive right away. Exam reminders and your study plan come with the morning and evening summary. While the app is open, study sessions also ring when they start.</p>
            {push.on ? <div className="row-actions"><DoBtn run={push.disable}>Turn off</DoBtn><DoBtn run={() => act('push.test', {}, { ok: 'Test sent' })}>Send a test</DoBtn></div> : <DoBtn kind="primary" icon={Bell} run={push.enable}>Turn on reminders</DoBtn>}
          </>}
          <Switch checked={me.prefs.morning !== false} onChange={(morning) => pref({ morning })} tip="Sent between 7 and 8 in the morning, on days with classes.">Today's classes every morning</Switch>
          <Switch checked={me.prefs.evening !== false} onChange={(evening) => pref({ evening })} tip="Sent between 7 and 8 in the evening, when tomorrow has classes.">Tomorrow's classes every evening</Switch>
        </section>
        <section><h2>Google and Apple Calendar</h2>
          <p className="muted">{t('calendar.tip')}</p>
          <div className="feed"><input className="input" readOnly value={feed} aria-label="Your calendar link" onFocus={(e) => e.target.select()} /><Btn icon={Copy} tip="Copy link" onClick={copy} /></div>
          <div className="row-actions"><a className="btn" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feed.replace(/^https?/, 'webcal'))}`} target="_blank" rel="noopener noreferrer"><CalendarPlus size={17} aria-hidden />Google Calendar</a><a className="btn" href={feed.replace(/^https?/, 'webcal')}><CalendarPlus size={17} aria-hidden />Apple Calendar</a><Btn icon={RefreshCw} kind="quiet" onClick={() => setAsk({ title: 'Make a new calendar link?', body: 'The old link stops working. Calendars that use it have to be added again.', yes: 'Make new link', danger: false, onYes: () => act('cal.reset', {}, { ok: 'New link made' }) })}>New link</Btn></div>
          <p className="muted small">Keep this link to yourself. Anyone who has it can see your routine. On Android, open Google Calendar in a computer browser once to add it; it then appears on your phone.</p>
        </section>
        <section><h2>Look</h2>
          <div className="themes" role="group" aria-label="Theme">{THEMES.map(([id, name]) => <button type="button" key={id} data-theme={id} aria-pressed={(me.prefs.theme || 'board') === id} onClick={() => pref({ theme: id })}><i /><i /><i /><span>{name}</span></button>)}</div>
          <Switch checked={me.prefs.h24} onChange={(h24) => pref({ h24 })}>24-hour clock</Switch>
        </section>
        <section><h2>My tags</h2>
          <p className="muted">For your personal routine. Only you see them.</p>
          <div className="tagpick">{mine.map((x) => <span key={x.id} className="tagedit"><button type="button" className={cx('tag', 'c-' + x.color)} onClick={() => setDlg({ tag: x })}>{x.name}</button><Btn icon={Trash2} tip={`Delete ${x.name}`} onClick={() => setAsk({ title: `Delete the tag ${x.name}?`, body: 'Entries that use it stay, without a tag.', yes: 'Delete tag', onYes: () => act('mytag.delete', { id: x.id }) })} /></span>)}<Btn icon={Plus} onClick={() => setDlg({ tag: null })}>New tag</Btn></div>
        </section>
        {!i.standalone && <section><h2>Install {appName}</h2>{i.ready ? <Btn icon={Download} kind="primary" onClick={() => i.install()}>{t('install.button')}</Btn> : <InstallSteps i={i} />}</section>}
        {me.role !== 'super' && <section><h2>Delete account</h2><p className="muted">Removes your notes, to-dos, plans and personal routine for good.</p><Btn kind="quiet" onClick={() => setDlg('delete')}>Delete my account</Btn></section>}
      </div>
      {dlg === 'name' && <FormDialog title="Edit name" init={{ name: me.name, nickname: me.nickname }} fields={[['name', { k: 'form.auth.name' }], ['nickname', { k: 'form.auth.nickname' }]]} yes="Save name" run={(v) => act('profile.save', v, { silent: true, ok: 'Saved' })} onClose={() => setDlg(null)} />}
      {dlg === 'pw' && <FormDialog title="Change password" init={{}} fields={[['current', { label: 'Current password', type: 'password' }], ['password', { label: 'New password', type: 'password', tip: 'At least 6 characters. Your other devices are signed out.' }]]} yes="Change password" run={(v) => act('password.change', v, { silent: true, ok: 'Password changed' })} onClose={() => setDlg(null)} />}
      {dlg === 'delete' && <FormDialog title="Delete your account?" init={{}} fields={[['password', { label: 'Your password', type: 'password' }]]} danger yes="Delete my account" run={async (v) => { const r = await act('account.delete', v, { silent: true }); if (r?.gone) await signedOut(); return r; }} onClose={() => setDlg(null)}><p>Everything you wrote is removed. This cannot be undone.</p></FormDialog>}
      {dlg === 'enroll' && <Dialog wide title="Semester and courses" onClose={() => setDlg(null)}><Enroll onDone={() => { setDlg(null); say('Semester saved'); }} /></Dialog>}
      {dlg && 'tag' in Object(dlg) && <TagDialog tag={dlg.tag} onClose={() => setDlg(null)} onSaved={() => setDlg(null)} />}
      {ask}
    </Page>
  );
}

/** A small dialog for simple forms. fields: [key, {k|label, tip, type, hint}] */
export function FormDialog({ title, init, fields, yes, run, onClose, danger, children }) {
  const [v, set] = useState(init);
  const [error, setError] = useState('');
  const go = async () => { const r = await run(v); if (r?.error) setError(r.error); else if (r) onClose(r); };
  return (
    <Dialog title={title} onClose={() => onClose()} foot={<><Btn onClick={() => onClose()}>Cancel</Btn><DoBtn kind={danger ? 'danger' : 'primary'} run={go}>{yes}</DoBtn></>}>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <form className="form" onSubmit={(e) => { e.preventDefault(); go(); }}>{fields.map(([key, f]) => <Field key={key} k={f.k} label={f.label} tip={f.tip} wide><Input type={f.type || 'text'} value={v[key]} placeholder={f.hint} autoComplete={f.type === 'password' ? (key === 'current' ? 'current-password' : 'new-password') : 'off'} onChange={(x) => { setError(''); set({ ...v, [key]: x }); }} /></Field>)}<button type="submit" hidden /></form>
    </Dialog>
  );
}
export { store, Tag, Seg };
