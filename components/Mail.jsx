'use client';
// Mail between people of a semester. It is fetched when this page opens, never in the background.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Ban, Check, Mail as MailIcon, PenLine, RefreshCw, Reply, Send, Trash2, UserPlus, X } from 'lucide-react';
import { go, rpc, store, useApp, usePeople } from './store.jsx';
import { Area, Btn, DoBtn, Empty, Field, Help, Input, Tabs, cx, useAsk } from './ui.jsx';
import { niceDate } from '../shared/schedule.js';

export default function Mail({ id, extra }) {
  const { data, t, act, say, today } = useApp();
  const me = data.me.id;
  const [box, setBox] = useState(null);
  const [tab, setTab] = useState('in');
  const [find, setFind] = useState('');
  const load = useCallback(async () => { try { setBox((await rpc('mail.load')).result); } catch (e) { say(e.message, true); setBox((b) => b || { mails: [], links: [] }); } }, [say]);
  const signal = data.mail.unread + data.mail.requests;
  useEffect(() => { load(); }, [load, signal]);
  const threads = useMemo(() => {
    const by = new Map();
    for (const m of box?.mails || []) { if (!by.has(m.thread_id)) by.set(m.thread_id, []); by.get(m.thread_id).push(m); }
    return [...by].map(([tid, l]) => ({ id: tid, list: [...l].reverse(), last: l[0], got: l.some((m) => m.received), sent: l.some((m) => m.from_id === me), unread: l.some((m) => m.received && !m.read_at) }));
  }, [box, me]);
  const answer = async (l, a, ok) => { const r = await act('mail.answer', { id: l.id, answer: a }, { ok }); await load(); return r; };
  const q = find.trim().toLowerCase();
  const others = (x) => [...new Set(x.list.flatMap((m) => [m.from_id !== me && m.from_nick, ...m.receivers.filter((r) => r.id !== me).map((r) => r.nickname)]).filter(Boolean))];
  const shown = threads.filter((x) => (tab === 'in' ? x.got : x.sent) && (!q || [...others(x), ...x.list.map((m) => `${m.subject} ${m.body}`)].join(' ').toLowerCase().includes(q)));
  const cur = threads.find((x) => String(x.id) === id);
  const special = id === 'new' || id === 'people';
  const day = (s) => new Date(s).toLocaleDateString('en-CA', { timeZone: data.app.tz });
  const requests = (box?.links || []).filter((l) => l.status === 'pending' && !l.mine);
  return (
    <div className={cx('page mail', (cur || special) && 'one')}>
      <aside className="mail-list">
        <header className="page-head"><h1>{t('mail.title')}</h1><Help text={t('mail.tip')} /><div className="page-actions"><DoBtn icon={RefreshCw} tip="Check for new mail" run={load} /><Btn kind="primary" icon={PenLine} onClick={() => go('mail/new')}>Write</Btn></div></header>
        {requests.map((l) => (
          <section key={l.id} className="askbox"><p><b>{l.name}</b> ({l.class_id}) has written to you for the first time.</p><div className="row-actions"><DoBtn kind="primary" icon={Check} run={() => answer(l, 'accept', 'You can read the mail now')}>Accept</DoBtn><DoBtn icon={X} run={() => answer(l, 'decline')}>Decline</DoBtn><DoBtn kind="quiet" icon={Ban} run={() => answer(l, 'block')}>Block</DoBtn></div></section>
        ))}
        <Tabs label="Mailbox" value={tab} onChange={setTab} options={[['in', 'Inbox', threads.filter((x) => x.unread).length], ['out', 'Sent']]} />
        {threads.length > 6 && <Input value={find} onChange={setFind} placeholder="Search mail" aria-label="Search mail" />}
        {!box && <p className="muted">Loading</p>}
        {box && !shown.length && <Empty>{q ? 'No mail matches that.' : tab === 'in' ? 'Your inbox is empty.' : 'You have not sent any mail yet.'}</Empty>}
        {shown.map((x) => (
          <a key={x.id} className={cx('mailrow', x.unread && 'unread')} aria-current={String(x.id) === id ? 'page' : undefined} href={`#/mail/${x.id}`}>
            <span><b>{others(x).join(', ') || 'Me'}</b><time>{day(x.last.sent_at) === today ? clockOf(x.last.sent_at, data) : niceDate(day(x.last.sent_at), { weekday: false })}</time></span>
            <span className="mail-subject">{x.list[0].subject}{x.list.length > 1 && <em>{x.list.length}</em>}</span>
            <small>{x.last.body}</small>
          </a>
        ))}
        {box && <button type="button" className="linkish" onClick={() => go('mail/people')}>People I have written with</button>}
      </aside>
      <section className="mail-main">
        {id === 'new' ? <Compose key={extra || 'new'} toId={Number(extra) || null} links={box?.links || []} onSent={async (th) => { await load(); go(`mail/${th}`); }} />
          : id === 'people' ? <Contacts links={box?.links || []} answer={answer} />
            : cur ? <Thread key={cur.id} x={cur} others={others(cur)} day={day} reload={load} links={box.links} answer={answer} />
              : <div className="mail-none"><MailIcon size={34} aria-hidden /><p>{id && box ? 'That mail was deleted.' : 'Pick a mail, or write one.'}</p></div>}
      </section>
    </div>
  );
}
const clockOf = (s, data) => new Date(s).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: !data.me.prefs.h24, timeZone: data.app.tz });

function Thread({ x, others, day, reload, links, answer }) {
  const { data, act } = useApp();
  const me = data.me.id;
  const [body, setBody] = useState(() => store.get(`mail.reply.${x.id}`) || '');
  const [ask, setAsk] = useAsk();
  const write = (v) => { setBody(v); store.set(`mail.reply.${x.id}`, v || null); };
  useEffect(() => { if (x.unread) act('mail.read', { thread: x.id }, { silent: true, now: (d) => ({ ...d, mail: { ...d.mail, unread: Math.max(0, d.mail.unread - x.list.filter((m) => m.received && !m.read_at).length) } }) }).then(reload); }, [x.id, x.unread]); // eslint-disable-line
  const last = x.list.at(-1);
  const to = last.from_id === me ? last.receivers.map((r) => r.id) : [last.from_id];
  const waiting = last.receivers.filter((r) => r.held);
  const one = to.length === 1 && links.find((l) => l.user_id === to[0]);
  const subject = x.list[0].subject;
  const send = async () => { const r = await act('mail.send', { to, subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`, body, reply_to: last.id }, { ok: 'Mail sent' }); if (r) { write(''); await reload(); } };
  return (
    <div className="thread">
      <header><Btn icon={ArrowLeft} tip="Back to the list" className="onlyphone" onClick={() => go('mail')} /><div><h2>{subject}</h2><small className="muted">With {others.join(', ') || 'nobody else'}</small></div>
        <Btn icon={Trash2} tip="Delete" onClick={() => setAsk({ title: 'Delete this conversation?', body: 'It is removed from your mailbox. The other person keeps their copy.', yes: 'Delete', onYes: async () => { if (await act('mail.delete', { thread: x.id })) { go('mail'); await reload(); } } })} />
        {one?.status === 'accepted' && <Btn icon={Ban} tip={`Block ${one.nickname}`} onClick={() => setAsk({ title: `Block ${one.nickname}?`, body: 'They can no longer write to you. You can undo this under People I have written with.', yes: 'Block', onYes: () => answer(one, 'block') })} />}</header>
      <div className="thread-body">
        {x.list.map((m) => (
          <article key={m.id} className={cx('letter', m.from_id === me && 'mine')}>
            <header><b>{m.from_id === me ? 'Me' : m.from_name}</b><span className="muted">to {m.receivers.map((r) => (r.id === me ? 'me' : r.nickname)).join(', ')}</span><time>{niceDate(day(m.sent_at))}, {clockOf(m.sent_at, data)}</time></header>
            {m.subject !== subject && !/^re:/i.test(m.subject) && <b>{m.subject}</b>}
            <p className="pre">{m.body}</p>
          </article>
        ))}
        {!!waiting.length && <p className="muted small">{waiting.map((r) => r.nickname).join(', ')} {waiting.length === 1 ? 'has' : 'have'} to accept your first mail before reading it.</p>}
      </div>
      {!waiting.length && <div className="reply"><textarea className="input" rows={3} value={body} maxLength={10000} aria-label="Your answer" placeholder={`Answer ${last.from_id === me ? others.join(', ') : last.from_nick}`} onChange={(e) => write(e.target.value)} /><DoBtn kind="primary" icon={Reply} disabled={!body.trim()} run={send}>Send answer</DoBtn></div>}
      {ask}
    </div>
  );
}

function Compose({ toId, links, onSent }) {
  const { act, t } = useApp();
  const people = usePeople();
  const draft = store.get('mail.draft') || {};
  const [v, setV] = useState({ to: toId ? [toId] : draft.to || [], subject: draft.subject || '', body: draft.body || '' });
  const [find, setFind] = useState('');
  const [error, setError] = useState('');
  const set = (p) => { setError(''); setV((s) => { const n = { ...s, ...p }; store.set('mail.draft', n); return n; }); };
  const link = new Map(links.map((l) => [l.user_id, l]));
  const all = [...(people || []), ...links.filter((l) => l.status === 'accepted' && !(people || []).some((p) => p.id === l.user_id)).map((l) => ({ id: l.user_id, name: l.name, nickname: l.nickname, class_id: l.class_id }))];
  const q = find.trim().toLowerCase();
  const hits = q ? all.filter((p) => !v.to.includes(p.id) && `${p.name} ${p.nickname} ${p.class_id}`.toLowerCase().includes(q)).slice(0, 8) : [];
  const known = !q && !v.to.length ? all.filter((p) => link.get(p.id)?.status === 'accepted').slice(0, 6) : [];
  const picked = v.to.map((x) => all.find((p) => p.id === x)).filter(Boolean);
  const fresh = picked.filter((p) => link.get(p.id)?.status !== 'accepted');
  const send = async () => { const r = await act('mail.send', { ...v, to: picked.map((p) => p.id) }, { silent: true, ok: 'Mail sent' }); if (r?.error) setError(r.error); else if (r) { store.set('mail.draft', null); onSent(r.thread); } };
  const add = (p) => { set({ to: [...v.to, p.id] }); setFind(''); };
  return (
    <div className="compose">
      <header><Btn icon={ArrowLeft} tip="Back to the list" className="onlyphone" onClick={() => go('mail')} /><h2>New mail</h2></header>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form">
        <Field k="form.mail.to" wide need group>
          <div className="topick">{picked.map((p) => <span key={p.id} className="tag big c-slate">{p.name}<button type="button" aria-label={`Remove ${p.name}`} onClick={() => set({ to: v.to.filter((x) => x !== p.id) })}><X size={14} aria-hidden /></button></span>)}<input className="input" value={find} placeholder={picked.length ? 'Add another person' : t('form.mail.to.hint')} aria-label={t('form.mail.to.label')} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) { e.preventDefault(); add(hits[0]); } }} /></div>
          {!!(hits.length || known.length) && <ul className="hits">{[...hits, ...known].map((p) => <li key={p.id}><button type="button" onClick={() => add(p)}><b>{p.name}</b>{p.cr && <span className="state green">CR</span>}<small>{p.class_id}{link.get(p.id)?.status === 'accepted' ? '' : ', first mail'}</small></button></li>)}</ul>}
          {q && people && !hits.length && <p className="muted small">Nobody in your semester matches that.</p>}
        </Field>
        <Field k="form.mail.subject" wide need><Input value={v.subject} onChange={(subject) => set({ subject })} maxLength={160} /></Field>
        <Field k="form.mail.body" wide need><Area rows={9} value={v.body} onChange={(body) => set({ body })} maxLength={10000} /></Field>
      </div>
      {!!fresh.length && <p className="muted small"><UserPlus size={14} aria-hidden /> {fresh.map((p) => p.nickname).join(', ')} {fresh.length === 1 ? 'gets' : 'get'} a request first and can read this after accepting it.</p>}
      <div className="row-actions"><DoBtn kind="primary" icon={Send} disabled={!picked.length || !v.subject.trim() || !v.body.trim()} run={send}>Send mail</DoBtn><Btn kind="quiet" onClick={() => { store.set('mail.draft', null); go('mail'); }}>Discard</Btn></div>
    </div>
  );
}
function Contacts({ links, answer }) {
  return (
    <div className="compose">
      <header><Btn icon={ArrowLeft} tip="Back to the list" onClick={() => go('mail')} /><h2>People I have written with</h2></header>
      {!links.length && <Empty>Nobody yet.</Empty>}
      {links.map((l) => <div key={l.id} className="gperson"><span><b>{l.name}</b><small>{l.status === 'pending' ? (l.mine ? 'Has not accepted yet' : 'Waits for your answer') : l.status === 'blocked' ? 'Blocked' : l.class_id}</small></span>{l.status === 'accepted' && <><Btn icon={PenLine} onClick={() => go(`mail/new/${l.user_id}`)}>Write</Btn><DoBtn icon={Ban} tip={`Block ${l.nickname}`} run={() => answer(l, 'block', `${l.nickname} is blocked`)} /></>}{l.status === 'blocked' && <DoBtn run={() => answer(l, 'unblock')}>Unblock</DoBtn>}{l.status === 'pending' && !l.mine && <DoBtn kind="primary" run={() => answer(l, 'accept')}>Accept</DoBtn>}</div>)}
    </div>
  );
}
