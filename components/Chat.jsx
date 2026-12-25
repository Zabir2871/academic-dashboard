'use client';
// Chat. Messages are stored on this device; the server only carries them over.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Ban, Check, MessageCircle, Send, Trash2, UserPlus, Users, X } from 'lucide-react';
import { go, rpc, store, useApp } from './store.jsx';
import { Btn, Course, DoBtn, Empty, Help, Input, Tabs, cx, useAsk } from './ui.jsx';
import { allMsgs, dropMsgs, newUid, openChat, saveMsgs } from './chat.js';

const Ctx = createContext(null);
export const useChat = () => useContext(Ctx);

export function ChatProvider({ open, children }) {
  const { data, say, act } = useApp();
  const me = data.me.id;
  const [msgs, setMsgs] = useState([]);
  const [links, setLinks] = useState([]);
  const [read, setRead] = useState({});
  const busy = useRef(false);
  const groups = useRef(data.groups);
  groups.current = data.groups;
  const openRef = useRef(open);
  openRef.current = open;

  const reload = useCallback(async () => {
    const days = new Map(groups.current.filter((g) => g.members.some((m) => m.user_id === me && m.status === 'member')).map((g) => ['g' + g.id, g.chat_days]));
    const all = await allMsgs();
    // The leader's time limit, and groups this person has left.
    const old = all.filter((m) => m.chat[0] === 'g' && (!days.has(m.chat) || Date.now() - new Date(m.at) > days.get(m.chat) * 86400e3));
    if (old.length) await dropMsgs(old.map((m) => m.uid));
    const gone = new Set(old.map((m) => m.uid));
    setMsgs(all.filter((m) => !gone.has(m.uid)));
  }, [me]);

  const pull = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      let ack = [];
      for (let i = 0; i < 5; i++) {
        const { result } = await rpc('chat.pull', { ack });
        setLinks(result.links);
        if (!result.messages.length) break;
        await saveMsgs(result.messages.map((m) => ({ uid: m.uid, chat: m.group_id ? 'g' + m.group_id : 'u' + m.from_id, from: m.from_id, name: m.from_name, body: m.body, at: m.sent_at })));
        ack = result.messages.map((m) => m.id); // deleted on the server with the next call
        await reload();
      }
    } catch {} finally { busy.current = false; }
  }, [reload]);

  useEffect(() => { openChat(me); setRead(store.get('chat.read.' + me) || {}); reload(); }, [me, reload]);
  useEffect(() => { reload(); }, [data.groups, reload]);
  const last = useRef(Date.now());
  useEffect(() => {
    last.current = Date.now();
    let t;
    const loop = async () => { if (document.visibilityState === 'visible') await pull(); const quiet = Date.now() - last.current > 90000; t = setTimeout(loop, openRef.current ? (quiet ? 12000 : 4000) : 60000); };
    loop();
    const wake = () => { if (document.visibilityState === 'visible') pull(); };
    document.addEventListener('visibilitychange', wake);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', wake); };
  }, [pull, open]);
  const seen = useCallback((chat) => setRead((r) => { const n = { ...r, [chat]: new Date().toISOString() }; store.set('chat.read.' + me, n); return n; }), [me]);

  const send = async (chat, body, again) => {
    last.current = Date.now();
    const m = again || { uid: newUid(), chat, from: me, mine: true, body, at: new Date().toISOString() };
    await saveMsgs([{ ...m, state: 'sending' }]);
    await reload();
    try { const { result } = await rpc('chat.send', { uid: m.uid, body: m.body, [chat[0] === 'g' ? 'group_id' : 'user_id']: Number(chat.slice(1)) }); await saveMsgs([{ ...m, at: result.sent_at || m.at, state: 'sent' }]); } catch (e) { await saveMsgs([{ ...m, state: 'failed' }]); say(e.message, true); }
    await reload();
  };
  const answer = async (id, a) => { const r = await act('chat.answer', { id, answer: a }); await pull(); return r; };
  const request = async (userId) => { const r = await act('chat.request', { user_id: userId }, { ok: 'Request sent' }); await pull(); return r; };
  const clear = async (chat) => { await dropMsgs(msgs.filter((m) => m.chat === chat).map((m) => m.uid)); await reload(); };
  const unread = (chat) => msgs.filter((m) => m.chat === chat && !m.mine && m.at > (read[chat] || '')).length;
  const requests = links.filter((l) => l.status === 'pending' && !l.mine);
  const total = [...new Set(msgs.map((m) => m.chat))].reduce((n, c) => n + unread(c), 0) + requests.length;
  return <Ctx.Provider value={{ msgs, links, requests, send, answer, request, clear, seen, unread, total, pull }}>{children}</Ctx.Provider>;
}

export default function Chat({ id }) {
  const { data, t } = useApp();
  const chat = useChat();
  const me = data.me.id;
  const groups = data.groups.filter((g) => g.members.some((m) => m.user_id === me && m.status === 'member'));
  const course = new Map(data.courses.map((c) => [c.id, c]));
  const rows = [
    ...groups.map((g) => ({ id: 'g' + g.id, group: g, name: `Group ${g.number}${g.name ? `, ${g.name}` : ''}`, c: course.get(g.course_id) })),
    ...chat.links.filter((l) => l.status === 'accepted').map((l) => ({ id: 'u' + l.user_id, link: l, name: l.nickname, full: l.name })),
  ].map((r) => ({ ...r, last: chat.msgs.filter((m) => m.chat === r.id).at(-1), n: chat.unread(r.id) })).sort((a, b) => (b.last?.at || '').localeCompare(a.last?.at || ''));
  const cur = rows.find((r) => r.id === id);
  const people = id === 'people';
  return (
    <div className={cx('page chat', (cur || people) && 'one')}>
      <aside className="chat-list">
        <header className="page-head"><h1>{t('chat.title')}</h1><Help text={t('chat.tip')} /><div className="page-actions"><Btn icon={UserPlus} tip="Find people" onClick={() => go('chat/people')} /></div></header>
        {chat.requests.map((l) => (
          <section key={l.id} className="chatreq"><p><b>{l.name}</b> ({l.class_id}) wants to chat with you.</p><div className="row-actions"><DoBtn kind="primary" icon={Check} run={async () => { if (await chat.answer(l.id, 'accept')) go('chat/u' + l.user_id); }}>Accept</DoBtn><DoBtn icon={X} run={() => chat.answer(l.id, 'decline')}>Decline</DoBtn><DoBtn kind="quiet" icon={Ban} run={() => chat.answer(l.id, 'block')}>Block</DoBtn></div></section>
        ))}
        {rows.map((r) => (
          <a key={r.id} className={cx('chatrow', r.n && 'unread')} aria-current={r.id === id ? 'page' : undefined} href={`#/chat/${r.id}`}>
            <span className={cx('face', r.c ? 'c-' + r.c.color : 'c-slate')}>{r.group ? <Users size={18} aria-hidden /> : r.name.slice(0, 1)}</span>
            <span><b>{r.name}</b>{r.c && <> <Course c={r.c} /></>}<small>{r.last ? `${r.last.mine ? 'You: ' : r.group ? `${r.last.name}: ` : ''}${r.last.body}` : 'No messages yet'}</small></span>{r.n > 0 && <em>{r.n}</em>}
          </a>
        ))}
        {!rows.length && !chat.requests.length && <Empty action={<Btn kind="primary" icon={UserPlus} onClick={() => go('chat/people')}>Find people</Btn>}>No chats yet. Send a request to someone in your semester, or join a group.</Empty>}
        {chat.links.filter((l) => l.status === 'pending' && l.mine).map((l) => <p key={l.id} className="muted small waiting">Waiting for {l.nickname} to accept. <button type="button" className="linkish" onClick={() => chat.answer(l.id, 'cancel')}>Take back</button></p>)}
        {chat.links.filter((l) => l.status === 'blocked').map((l) => <p key={l.id} className="muted small waiting">You blocked {l.nickname}. <button type="button" className="linkish" onClick={() => chat.answer(l.id, 'unblock')}>Unblock</button></p>)}
      </aside>
      <section className="chat-main">{people ? <People /> : cur ? <Thread key={cur.id} r={cur} /> : <div className="chat-none"><MessageCircle size={34} aria-hidden /><p>Pick a chat, or find someone in your semester.</p></div>}</section>
    </div>
  );
}

function Thread({ r }) {
  const { data, h24 } = useApp();
  const chat = useChat();
  const [text, setText] = useState('');
  const [ask, setAsk] = useAsk();
  const end = useRef(null);
  const list = chat.msgs.filter((m) => m.chat === r.id);
  const n = list.length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); chat.seen(r.id); }, [n, r.id]); // eslint-disable-line
  const send = (e) => { e?.preventDefault(); const v = text.trim(); if (!v) return; setText(''); chat.send(r.id, v); };
  const day = (s) => new Date(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: data.app.tz });
  return (
    <div className="thread">
      <header><Btn icon={ArrowLeft} tip="All chats" className="onlyphone" onClick={() => go('chat')} /><div><b>{r.name}</b>{r.c && <> <Course c={r.c} /></>}<small className="muted">{r.group ? `${r.group.members.filter((m) => m.status === 'member').map((m) => m.nickname).join(', ')}` : r.full}</small></div>
        {r.group && <Btn icon={Users} tip="Open the group" onClick={() => go(`groups/${r.group.id}`)} />}
        <Btn icon={Trash2} tip="Delete this chat from my device" onClick={() => setAsk({ title: 'Delete this chat?', body: 'It is deleted from this device only. Other people keep their copy.', yes: 'Delete chat', onYes: () => chat.clear(r.id) })} />
        {r.link && <Btn icon={Ban} tip={`Block ${r.name}`} onClick={() => setAsk({ title: `Block ${r.name}?`, body: 'They can no longer write to you or send requests. You can undo this from the chat list.', yes: 'Block', onYes: async () => { await chat.answer(r.link.id, 'block'); go('chat'); } })} />}</header>
      <div className="thread-body">
        <p className="thread-note">{r.group ? `Kept on your device. Deleted after ${r.group.chat_days} ${r.group.chat_days === 1 ? 'day' : 'days'}, set by the group leader.` : 'Kept on your device only.'}</p>
        {list.map((m, i) => { const p = list[i - 1]; const d = day(m.at); return <div key={m.uid} className="msgwrap">{(!p || day(p.at) !== d) && <p className="thread-day">{d}</p>}<div className={cx('msg', m.mine && 'mine', m.state === 'failed' && 'failed')}>{r.group && !m.mine && p?.from !== m.from && <b>{m.name}</b>}<span className="pre">{m.body}</span><small>{m.state === 'sending' ? 'Sending' : m.state === 'failed' ? <button type="button" className="linkish" onClick={() => chat.send(r.id, m.body, m)}>Not sent. Try again</button> : new Date(m.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: !h24, timeZone: data.app.tz })}</small></div></div>; })}
        <span ref={end} />
      </div>
      <form className="composer" onSubmit={send}><textarea value={text} rows={1} maxLength={2000} placeholder="Write a message" aria-label="Write a message" enterKeyHint="send" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer: fine)').matches) send(e); }} /><Btn type="submit" kind="primary" icon={Send} tip="Send" disabled={!text.trim()} /></form>
      {ask}
    </div>
  );
}

export function usePeople() {
  const { say } = useApp();
  const [people, set] = useState(null);
  useEffect(() => { rpc('people.load').then((r) => set(r.result.people)).catch((e) => say(e.message, true)); }, [say]);
  return people;
}
function People() {
  const { data } = useApp();
  const chat = useChat();
  const people = usePeople();
  const [find, setFind] = useState('');
  const link = useMemo(() => new Map(chat.links.map((l) => [l.user_id, l])), [chat.links]);
  const q = find.trim().toLowerCase();
  const list = (people || []).filter((p) => !q || `${p.name} ${p.nickname} ${p.class_id}`.toLowerCase().includes(q));
  return (
    <div className="people">
      <header><Btn icon={ArrowLeft} tip="All chats" onClick={() => go('chat')} /><h2>People in {data.semesters.find((s) => s.id === data.me.semester_id)?.title || 'your semester'}</h2></header>
      <Input value={find} onChange={setFind} placeholder="Search by name or class ID" aria-label="Search people" />
      {people && !list.length && <Empty>{q ? 'Nobody matches that.' : 'Nobody else has joined your semester yet.'}</Empty>}
      <ul>{list.map((p) => { const l = link.get(p.id); return <li key={p.id}><span className="face c-slate">{p.nickname.slice(0, 1)}</span><span><b>{p.name}</b>{p.cr && <span className="state green"> CR</span>}<small>{p.nickname}, {p.class_id}</small></span>
        {!l && <DoBtn run={() => chat.request(p.id)}>Ask to chat</DoBtn>}{l?.status === 'pending' && (l.mine ? <span className="muted small">Asked</span> : <DoBtn kind="primary" run={async () => { if (await chat.answer(l.id, 'accept')) go('chat/u' + p.id); }}>Accept</DoBtn>)}{l?.status === 'accepted' && <Btn onClick={() => go('chat/u' + p.id)}>Open chat</Btn>}{l?.status === 'blocked' && <DoBtn run={() => chat.answer(l.id, 'unblock')}>Unblock</DoBtn>}</li>; })}</ul>
    </div>
  );
}
