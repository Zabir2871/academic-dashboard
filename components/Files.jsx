'use client';
// Google Drive files grouped by course, and announcements.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, FileText, Folder, Link2, Lock, Megaphone, Pencil, Pin, Plus, Presentation, Sheet as SheetIcon, Trash2 } from 'lucide-react';
import { canManage, crMode, go, rpc, useApp } from './store.jsx';
import { Area, Btn, Check2, Course, Dialog, DoBtn, Empty, Field, Input, Page, Select, Tabs, cx, useAsk } from './ui.jsx';
import { niceDate } from '../shared/schedule.js';

/** The page Google offers for showing a file inside another page. Null for anything that is not on Drive. */
export function preview(link) {
  let u;
  try { u = new URL(link); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const id = (u.pathname.match(/\/d\/([\w-]{10,})/) || [])[1] || (/^[\w-]{10,}$/.test(u.searchParams.get('id') || '') ? u.searchParams.get('id') : null);
  if (u.hostname === 'drive.google.com') {
    const folder = u.pathname.match(/\/folders\/([\w-]{10,})/);
    if (folder) return { src: `https://drive.google.com/embeddedfolderview?id=${folder[1]}#list`, icon: Folder };
    return id ? { src: `https://drive.google.com/file/d/${id}/preview`, icon: FileText } : null;
  }
  if (u.hostname === 'docs.google.com' && id) {
    const kind = u.pathname.split('/')[1];
    if (kind === 'presentation') return { src: `https://docs.google.com/presentation/d/${id}/embed`, icon: Presentation };
    if (kind === 'spreadsheets') return { src: `https://docs.google.com/spreadsheets/d/${id}/preview`, icon: SheetIcon };
    if (kind === 'document') return { src: `https://docs.google.com/document/d/${id}/preview`, icon: FileText };
  }
  return null;
}
export function Viewer({ f, onClose }) {
  const p = preview(f.url);
  return (
    <Dialog wide className="viewer" title={f.title} onClose={onClose} head={<a className="btn icon" href={f.url} target="_blank" rel="noopener noreferrer" aria-label="Open in Google Drive" data-tip="Open in Google Drive"><ExternalLink size={17} aria-hidden /></a>}>
      <iframe className="viewer-frame" src={p.src} title={f.title} allow="autoplay" allowFullScreen referrerPolicy="no-referrer" />
      <p className="muted small">If Google asks for access, the owner has to set sharing to "Anyone with the link".</p>
    </Dialog>
  );
}

export function Files({ openId, courseId }) {
  const { data, act, t, say } = useApp();
  const me = data.me;
  const sems = data.semesters.filter((s) => canManage(me, s.id));
  const [sem, setSem] = useState(null); // null: my own courses
  const [more, setMore] = useState(null);
  const [edit, setEdit] = useState(null);
  const [view, setView] = useState(null);
  const [find, setFind] = useState('');
  const [ask, setAsk] = useAsk();
  const load = useCallback(async () => { if (sem === null) { setMore(null); return; } try { setMore((await rpc('files.load', { semester_id: sem === 'all' ? null : sem })).result); } catch (e) { say(e.message, true); } }, [sem, say]);
  useEffect(() => { load(); }, [load]);
  const src = sem === null ? data : more || { files: [], courses: [] };
  const courses = src.courses.filter((c) => !courseId || c.id === courseId);
  const q = find.trim().toLowerCase();
  const open = (f) => { if (preview(f.url)) setView(f); else window.open(f.url, '_blank', 'noopener,noreferrer'); };
  useEffect(() => { const f = openId && data.files.find((x) => String(x.id) === openId); if (f && preview(f.url)) setView(f); }, [openId]); // eslint-disable-line
  const done = async (r) => { if (r) await load(); return r; };
  const may = (f, c) => (f.owner_id ? f.owner_id === me.id : canManage(me, c.semester_id));
  const groups = courses.map((c) => ({ c, list: src.files.filter((f) => f.course_id === c.id && (!q || `${f.title} ${f.note}`.toLowerCase().includes(q))) }));
  const any = groups.some((g) => g.list.length);
  return (
    <>
      <div className="bar">
        {!courseId && <Input value={find} onChange={setFind} placeholder="Search files" aria-label="Search files" />}
        {!courseId && !!sems.length && <Select aria-label="Whose courses" value={sem} onChange={setSem} empty="My courses" options={[...sems.map((s) => [s.id, `${s.title}, all courses`]), ...(me.role === 'super' ? [['all', 'Every semester']] : [])]} />}
        <Btn kind="primary" icon={Plus} onClick={() => setEdit({ course_id: courseId || null })}>Add a file</Btn>
      </div>
      {!any && <Empty>{q ? 'No file matches that.' : 'No files yet. Paste a Google Drive link to add the first one.'}</Empty>}
      <div className={courseId ? '' : 'filegroups'}>
        {groups.filter((g) => g.list.length).map(({ c, list }) => (
          <section key={c.id} className={'c-' + c.color}>
            {!courseId && <h2><Course c={c} long /></h2>}
            {list.map((f) => { const P = preview(f.url)?.icon || Link2; return (
              <div key={f.id} className="filerow"><button type="button" onClick={() => open(f)}><P size={19} aria-hidden /><span><b>{f.title}</b>{f.note && <small>{f.note}</small>}</span>{f.owner_id && <Lock size={14} aria-label="Only you can see this" />}</button>
                {may(f, c) && <><Btn icon={Pencil} tip="Edit" onClick={() => setEdit(f)} /><Btn icon={Trash2} tip="Remove" onClick={() => setAsk({ title: `Remove ${f.title}?`, body: 'Only the link is removed here. The file stays on Google Drive.', yes: 'Remove', onYes: async () => done(await act('file.delete', { id: f.id }, { ok: 'Removed' })) })} /></>}
              </div>); })}
          </section>
        ))}
      </div>
      {edit && <FileDialog f={edit} courses={src.courses} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await load(); }} />}
      {view && <Viewer f={view} onClose={() => { setView(null); if (openId) go('pages/files'); }} />}
      {ask}
    </>
  );
}
function FileDialog({ f, courses, onClose, onSaved }) {
  const { data, act } = useApp();
  const [v, set] = useState({ title: '', url: '', note: '', course_id: null, notify: true, ...f, shared: f.id ? !f.owner_id : false });
  const [error, setError] = useState('');
  const up = (k) => (x) => { setError(''); set({ ...v, [k]: x }); };
  const c = courses.find((x) => x.id === v.course_id);
  const manage = c && canManage(data.me, c.semester_id);
  const drive = v.url && preview(v.url);
  const save = async () => { const r = await act('file.save', { ...v, shared: v.shared && manage }, { silent: true, ok: 'File saved' }); if (r?.error) setError(r.error); else if (r) onSaved(); };
  return (
    <Dialog title={f.id ? 'Edit file' : 'Add a file from Google Drive'} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={save}>Save file</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form">
        <Field k="form.file.url" wide need><Input type="url" value={v.url} onChange={up('url')} /></Field>
        {v.url && !drive && <p className="muted small wide">This is not a Google Drive file link, so it opens in a new tab.</p>}
        <Field k="form.file.title" wide need><Input value={v.title} onChange={up('title')} maxLength={160} /></Field>
        <Field k="form.file.course_id" wide need><Select empty value={v.course_id} onChange={up('course_id')} options={courses.map((x) => [x.id, x.title])} /></Field>
        <Field k="form.file.note" wide><Input value={v.note} onChange={up('note')} /></Field>
        {manage && <div className="field wide"><Check2 checked={v.shared} onChange={up('shared')}>Share with everyone who takes this course</Check2></div>}
        {manage && v.shared && !f.id && <div className="field wide"><Check2 checked={v.notify} onChange={up('notify')}>Notify them</Check2></div>}
      </div>
      {!v.shared && <p className="muted small">Only you will see this link here.</p>}
    </Dialog>
  );
}

// ---- announcements ----
export function Announcements({ id }) {
  const { data, act, t, say } = useApp();
  const me = data.me;
  const sems = data.semesters.filter((s) => canManage(me, s.id));
  const [sem, setSem] = useState(null);
  const [more, setMore] = useState(null);
  const [edit, setEdit] = useState(null);
  const [ask, setAsk] = useAsk();
  const load = useCallback(async () => { if (sem === null) { setMore(null); return; } try { setMore((await rpc('announce.load', { semester_id: sem })).result.announcements); } catch (e) { say(e.message, true); } }, [sem, say]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (id) document.getElementById('a' + id)?.scrollIntoView({ block: 'center' }); }, [id]);
  const list = sem === null ? data.announcements : more || [];
  const courses = useMemo(() => new Map(data.courses.map((c) => [c.id, c])), [data.courses]);
  return (
    <Page title={t('announcements.title')} tip={t('announcements.tip')} actions={!!sems.length && <Btn kind="primary" icon={Megaphone} onClick={() => setEdit({ semester_id: sem || (sems.find((s) => s.id === me.semester_id) || sems[0]).id })}>New announcement</Btn>}>
      {!!sems.length && <div className="bar"><Select aria-label="Semester" value={sem} onChange={setSem} empty="Sent to me" options={sems.map((s) => [s.id, `Sent to ${s.title}`])} /></div>}
      {!list.length && <Empty>No announcements yet.</Empty>}
      <div className="news">
        {list.map((a) => (
          <article key={a.id} id={'a' + a.id} className={cx(String(a.id) === id && 'hit')}>
            <header>{a.pinned && <Pin size={16} aria-label="Pinned" />}<h2>{a.title}</h2><Course c={courses.get(a.course_id)} />
              {canManage(me, a.semester_id) && <span className="mini-actions"><Btn icon={Pencil} tip="Edit" onClick={() => setEdit(a)} /><Btn icon={Trash2} tip="Delete" onClick={() => setAsk({ title: `Delete ${a.title}?`, yes: 'Delete', onYes: async () => { await act('announce.delete', { id: a.id }, { ok: 'Deleted' }); await load(); } })} /></span>}</header>
            {a.body && <p className="pre">{a.body}</p>}
            {!!a.links.length && <div className="row-actions">{a.links.map((l, i) => <a key={i} className="btn" href={l.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden />{l.label || new URL(l.url).hostname.replace(/^www\./, '')}</a>)}</div>}
            <small className="muted">{a.by_name || 'SuperUser'}, {niceDate(a.created_at.slice(0, 10))}{a.semester_id === null && ', to everyone'}</small>
          </article>
        ))}
      </div>
      {edit && <AnnounceDialog a={edit} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await load(); }} />}
      {ask}
    </Page>
  );
}
export function AnnounceDialog({ a, courses, onClose, onSaved }) {
  const { data, act, say } = useApp();
  const sems = data.semesters.filter((s) => canManage(data.me, s.id));
  const [v, set] = useState({ title: '', body: '', course_id: null, pinned: false, notify: true, ...a, links: a.links?.length ? a.links : [{ label: '', url: '' }] });
  const [error, setError] = useState('');
  const up = (k) => (x) => { setError(''); set({ ...v, [k]: x }); };
  const link = (i, p) => up('links')(v.links.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const list = courses || (v.semester_id === data.me.semester_id ? data.courses : []);
  const save = async () => { const r = await act('announce.save', v, { silent: true }); if (r?.error) setError(r.error); else if (r) { say(a.id ? 'Saved' : v.notify ? `Sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}` : 'Announcement added'); onSaved?.(); onClose(); } };
  return (
    <Dialog title={a.id ? 'Edit announcement' : 'New announcement'} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" icon={Megaphone} run={save}>{a.id ? 'Save' : 'Send'}</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form">
        {!a.id && !courses && (sems.length > 1 || data.me.role === 'super') && <Field label="Semester" wide><Select value={v.semester_id} onChange={(x) => set({ ...v, semester_id: x, course_id: null })} empty={data.me.role === 'super' ? 'Everyone in every semester' : false} options={sems.map((s) => [s.id, s.title])} /></Field>}
        <Field k="form.notice.title" wide need><Input value={v.title} onChange={up('title')} maxLength={120} /></Field>
        <Field k="form.notice.body" wide><Area value={v.body} onChange={up('body')} /></Field>
        <Field k="form.notice.links" wide group><div className="linkrows">{v.links.map((l, i) => <div key={i}><input className="input" type="url" value={l.url} placeholder="https://docs.google.com/spreadsheets/…" aria-label="Link" onChange={(e) => link(i, { url: e.target.value })} /><input className="input" value={l.label} placeholder="Name, e.g. Group list" aria-label="Name of the link" onChange={(e) => link(i, { label: e.target.value })} /><Btn icon={Trash2} tip="Remove link" onClick={() => up('links')(v.links.filter((_, j) => j !== i))} /></div>)}<Btn icon={Plus} onClick={() => up('links')([...v.links, { label: '', url: '' }])}>Add another link</Btn></div></Field>
        {!!list.length && <Field k="form.notice.course_id" wide><Select empty value={v.course_id} onChange={up('course_id')} options={list.map((c) => [c.id, `Only ${c.title}`])} /></Field>}
        <div className="field wide"><Check2 checked={v.pinned} onChange={up('pinned')}>Keep it at the top of everyone's dashboard</Check2></div>
        {!a.id && <div className="field wide"><Check2 checked={v.notify} onChange={up('notify')}>Send a notification</Check2></div>}
      </div>
    </Dialog>
  );
}
export { Tabs, crMode };
