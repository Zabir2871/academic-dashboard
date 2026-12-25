'use client';
// Groups for assignments, term papers and presentations.
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CalendarPlus, Check, Crown, Megaphone, Moon, Pencil, Pin, PinOff, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { canManage, go, rpc, store, useApp, usePeople, useWorld } from './store.jsx';
import { Area, Btn, Check2, Course, Dialog, DoBtn, Empty, EventName, Field, Input, LinkButtons, LinkRows, Num, Page, Section, Seg, Select, Times, cx, useAsk } from './ui.jsx';
import { addDays, niceDate, relativeDay } from '../shared/schedule.js';
import { ItemForm } from './Item.jsx';

const members = (g) => g.members.filter((m) => m.status === 'member');
const title = (g) => `Group ${g.number}${g.name ? `, ${g.name}` : ''}`;

export function useGroups(semId) {
  const { say } = useApp();
  const [list, set] = useState(null);
  const load = useCallback(async () => { try { set((await rpc('groups.load', { semester_id: semId })).result.groups); } catch (e) { say(e.message, true); } }, [semId, say]);
  useEffect(() => { load(); }, [load]);
  return [list, load];
}

export default function Groups({ id, extra }) {
  const { data, t, act, today } = useApp();
  const w = useWorld();
  const [list, load] = useGroups(data.me.semester_id);
  const [make, setMake] = useState(id === 'for' ? { item_id: Number(extra), course_id: w.item.get(Number(extra))?.course_id } : null);
  const me = data.me.id;
  if (id && id !== 'for') return <OneGroup id={Number(id)} reload={load} />;
  const mine = data.groups.filter((g) => members(g).some((m) => m.user_id === me));
  const invites = data.groups.filter((g) => g.members.some((m) => m.user_id === me && m.status === 'invited'));
  const open = (list || []).filter((g) => !mine.some((x) => x.id === g.id) && !invites.some((x) => x.id === g.id));
  const work = w.occ(today, addDays(today, 120)).filter((o) => o.item.group_work && !o.cancelled);
  const has = (o) => mine.find((g) => g.item_id === o.item_id || (!g.item_id && g.course_id === o.course_id));
  const focus = id === 'for' ? w.item.get(Number(extra)) : null;
  const shown = focus ? open.filter((g) => g.course_id === focus.course_id && (!g.item_id || g.item_id === focus.id)) : open;
  const byCourse = data.courses.map((c) => ({ c, l: shown.filter((g) => g.course_id === c.id) })).filter((x) => x.l.length);
  return (
    <Page title={t('groups.title')} tip={t('groups.tip')} actions={<Btn kind="primary" icon={Plus} disabled={!data.courses.length} onClick={() => setMake({})}>Make a group</Btn>}>
      {invites.map((g) => <section key={g.id} className="askbox"><p><b>{g.members.find((m) => m.user_id === g.leader_id)?.name || 'A group'}</b> invites you to {title(g)} <Course c={w.course.get(g.course_id)} /></p><div className="row-actions"><DoBtn kind="primary" icon={Check} run={async () => { if (await act('group.answer', { id: g.id, ok: true }, { ok: `You joined ${title(g)}` })) go(`groups/${g.id}`); }}>Join</DoBtn><DoBtn icon={X} run={() => act('group.answer', { id: g.id, ok: false })}>No, thanks</DoBtn></div></section>)}
      {!!work.length && <Section title="Group work coming up"><div className="list">{work.map((o) => { const g = has(o); return <div key={o.key} className={cx('gwork', 'c-' + w.colour(o))}><a href={`#/item/${o.item_id}/${o.orig_date}`}><b><EventName o={o} w={w} /></b><small>{niceDate(o.date)}, {relativeDay(o.date, today).toLowerCase()}{o.item.group_size ? `, up to ${o.item.group_size} people` : ''}</small></a>{g ? <Btn onClick={() => go(`groups/${g.id}`)}>{`Group ${g.number}`}</Btn> : <Btn kind="primary" onClick={() => setMake({ course_id: o.course_id, item_id: o.item_id })}>Make a group</Btn>}</div>; })}</div></Section>}
      <Section title="My groups">
        {!mine.length && <Empty>You are not in a group yet. Make one, or ask to join one below.</Empty>}
        <div className="groupcards">{mine.map((g) => <a key={g.id} className={cx('groupcard', 'c-' + (w.course.get(g.course_id)?.color || 'grey'))} href={`#/groups/${g.id}`}><b className="gnum">{g.number}</b><span><b>{g.name || `Group ${g.number}`}</b><Course c={w.course.get(g.course_id)} long /><small>{members(g).map((m) => m.nickname).join(', ')}</small>{g.leader_id === me && g.members.some((m) => m.status === 'asked') && <small className="hot">{g.members.filter((m) => m.status === 'asked').length} waiting to join</small>}</span></a>)}</div>
      </Section>
      <Section title={focus ? `Groups for ${w.name({ ...focus, course: w.course.get(focus.course_id), tag: w.tag.get(focus.tag_id), item: focus })}` : 'Other groups in my courses'}>
        {list && !shown.length && <Empty>No other groups yet.</Empty>}
        {byCourse.map(({ c, l }) => <div key={c.id} className="gcourse"><h3><Course c={c} long /></h3>{l.map((g) => { const n = members(g).length; const asked = g.members.some((m) => m.user_id === me && m.status === 'asked'); return <div key={g.id} className="gopen"><span><b>{title(g)}</b><small>{members(g).map((m) => m.nickname).join(', ')}, {n} of {g.max_size}{g.item_id && w.item.get(g.item_id) ? `, for ${w.item.get(g.item_id).title}` : ''}</small></span>{asked ? <span className="muted small">Asked</span> : n >= g.max_size ? <span className="muted small">Full</span> : <DoBtn run={async () => { if (await act('group.ask', { id: g.id }, { ok: 'The leader has your request' })) await load(); }}>Ask to join</DoBtn>}</div>; })}</div>)}
      </Section>
      {make && <GroupDialog g={make} onClose={() => { setMake(null); if (id === 'for') go(`groups`); }} onSaved={(gid) => { setMake(null); go(`groups/${gid}`); }} />}
    </Page>
  );
}

function GroupDialog({ g, onClose, onSaved }) {
  const { data, act } = useApp();
  const w = useWorld();
  const [v, set] = useState({ course_id: null, item_id: null, name: '', max_size: 5, ...g });
  const [error, setError] = useState('');
  const up = (k) => (x) => { setError(''); set({ ...v, [k]: x }); };
  const items = data.items.filter((i) => i.group_work && i.course_id === v.course_id);
  const item = items.find((i) => i.id === v.item_id);
  const save = async () => { const r = await act('group.save', v, { silent: true, ok: g.id ? 'Group saved' : 'Group made' }); if (r?.error) setError(r.error); else if (r) onSaved(r.id); };
  return (
    <Dialog title={g.id ? `Edit Group ${g.number}` : 'Make a group'} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={save}>{g.id ? 'Save group' : 'Make group'}</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form">
        {!g.id && <Field k="form.group.course_id" wide need><Select empty value={v.course_id} onChange={(x) => set({ ...v, course_id: x, item_id: null })} options={data.courses.map((c) => [c.id, c.title])} /></Field>}
        {!g.id && !!items.length && <Field k="form.group.item_id" wide><Select empty value={v.item_id} onChange={up('item_id')} options={items.map((i) => [i.id, `${i.title || w.tag.get(i.tag_id)?.name}${i.date ? `, ${niceDate(i.date)}` : ''}`])} /></Field>}
        <Field k="form.group.name" wide><Input value={v.name} onChange={up('name')} maxLength={60} /></Field>
        <Field k="form.group.max_size" group>{item?.group_size && !g.id ? <span>{item.group_size}, set by the CR</span> : <Num label="Most members" value={v.max_size} min={2} max={60} onChange={up('max_size')} unit="people" />}</Field>
      </div>
      {!g.id && <p className="muted small">You become the leader. You can hand it over later.</p>}
    </Dialog>
  );
}

function OneGroup({ id, reload }) {
  const { data, act, today } = useApp();
  const w = useWorld();
  const g = data.groups.find((x) => x.id === id);
  const [dlg, setDlg] = useState(null);
  const [ask, setAsk] = useAsk();
  const me = data.me.id;
  if (!g || !members(g).some((m) => m.user_id === me)) return <Page title="Group"><Empty action={<Btn onClick={() => go('groups')}>See all groups</Btn>}>You are not a member of this group, or it was deleted.</Empty></Page>;
  const lead = g.leader_id === me;
  const c = w.course.get(g.course_id);
  const asked = g.members.filter((m) => m.status === 'asked');
  const invited = g.members.filter((m) => m.status === 'invited');
  const soon = w.occ(addDays(today, -7), addDays(today, 150)).filter((o) => o.group_id === g.id || (o.item.group_work && o.course_id === g.course_id && (!g.item_id || g.item_id === o.item_id)));
  const due = soon.find((o) => o.item.group_work && o.date > today);
  const do_ = async (a, p, ok) => { const r = await act(a, { id: g.id, ...p }, { ok }); if (r) reload(); return r; };
  const leave = () => setAsk({ title: `Leave ${title(g)}?`, body: members(g).length === 1 ? 'You are the only member, so the group is deleted.' : lead ? 'The next member becomes the leader.' : 'You no longer see its announcements and deadlines.', yes: 'Leave group', onYes: async () => { if (await do_('group.remove', {})) go('groups'); } });
  return (
    <div className={cx('page', c && 'c-' + c.color)}>
      <header className="course-head"><Btn icon={ArrowLeft} tip="All groups" onClick={() => go('groups')} /><div><small><Course c={c} long /></small><h1>{title(g)}</h1></div></header>
      <div className="desk">
        <div>
          <Posts g={g} lead={lead} c={c} />
          <Section title="Shared deadlines and work" tip="Everyone in the group has these in their routine." actions={lead && <><Btn icon={CalendarPlus} onClick={() => setDlg('item')}>Add for the group</Btn><Btn icon={Moon} onClick={() => setDlg('prep')}>Night prep</Btn></>}>
            {!soon.length && <Empty>{lead ? 'Nothing yet. Add a deadline or meeting, or plan night prep.' : 'Nothing yet. The leader can add deadlines, meetings and night prep.'}</Empty>}
            <div className="list">{soon.map((o) => <a key={o.key} className={cx('gwork', 'c-' + w.colour(o), o.date < today && 'pastwork')} href={`#/item/${o.item_id}/${o.orig_date}`}><span><b>{o.group_id ? o.title || o.tag?.name : <EventName o={o} w={w} />}</b><small>{niceDate(o.date)}, <Times date={o.date} start={o.start} end={o.end} />{o.item.details && `. ${o.item.details.split('\n')[0]}`}</small></span><span className={cx('tag', 'c-' + (o.group_id ? 'indigo' : o.tag?.color))}>{o.group_id ? 'Group' : o.tag?.name}</span></a>)}</div>
          </Section>
        </div>
        <aside>
          {lead && !!asked.length && <Section title="Want to join">{asked.map((m) => <div key={m.user_id} className="gperson"><span><b>{m.name}</b><small>{m.class_id}</small></span><DoBtn kind="primary" run={() => do_('group.answer', { user_id: m.user_id, ok: true })}>Accept</DoBtn><DoBtn run={() => do_('group.answer', { user_id: m.user_id, ok: false })}>No</DoBtn></div>)}</Section>}
          <Section title={`Members, ${members(g).length} of ${g.max_size}`} actions={lead && members(g).length < g.max_size && <Btn icon={UserPlus} onClick={() => setDlg('invite')}>Invite</Btn>}>
            {members(g).map((m) => <div key={m.user_id} className="gperson"><span><b>{m.name}</b><small>{m.class_id}</small></span>{m.user_id === g.leader_id && <span className="state amber"><Crown size={14} aria-hidden /> Leader</span>}{lead && m.user_id !== me && <><Btn icon={Crown} tip={`Make ${m.nickname} the leader`} onClick={() => setAsk({ title: `Make ${m.name} the leader?`, body: 'You stay a member.', yes: 'Hand over', danger: false, onYes: () => do_('group.leader', { user_id: m.user_id }) })} /><Btn icon={X} tip={`Remove ${m.nickname}`} onClick={() => setAsk({ title: `Remove ${m.name} from the group?`, yes: 'Remove', onYes: () => do_('group.remove', { user_id: m.user_id }) })} /></>}</div>)}
            {invited.map((m) => <div key={m.user_id} className="gperson dim"><span><b>{m.name}</b><small>Invited</small></span>{lead && <Btn icon={X} tip="Take back" onClick={() => do_('group.remove', { user_id: m.user_id })} />}</div>)}
          </Section>
          <div className="row-actions">{lead && <Btn icon={Pencil} onClick={() => setDlg('edit')}>Group settings</Btn>}<Btn kind="quiet" onClick={leave}>Leave group</Btn>{lead && <Btn kind="quiet" icon={Trash2} onClick={() => setAsk({ title: `Delete ${title(g)}?`, body: 'Its announcements, deadlines and night prep are removed for every member.', yes: 'Delete group', onYes: async () => { if (await do_('group.delete', {})) go('groups'); } })}>Delete</Btn>}</div>
        </aside>
      </div>
      {dlg === 'edit' && <GroupDialog g={g} onClose={() => setDlg(null)} onSaved={() => { setDlg(null); reload(); }} />}
      {dlg === 'invite' && <Invite g={g} c={c} onClose={() => setDlg(null)} act={do_} />}
      {dlg === 'item' && <ItemForm group={g} onClose={() => setDlg(null)} onSaved={() => setDlg(null)} />}
      {dlg === 'prep' && <Prep g={g} due={due?.date} has={soon.some((o) => o.item.prep && o.date >= today)} onClose={() => setDlg(null)} act={do_} />}
      {ask}
    </div>
  );
}
/** What members tell each other, under the name of the person who wrote it. */
function Posts({ g, lead }) {
  const { data, act, t, say } = useApp();
  const [list, set] = useState(null);
  const [by, setBy] = useState(store.get('posts.by') || 'person');
  const [edit, setEdit] = useState(null);
  const [ask, setAsk] = useAsk();
  const me = data.me.id;
  const load = useCallback(async () => { try { set((await rpc('group.posts', { id: g.id })).result.posts); } catch (e) { say(e.message, true); } }, [g.id, say]);
  const news = data.notifications.filter((n) => n.link === `groups/${g.id}`).length;
  useEffect(() => { load(); }, [load, news]);
  const day = (s) => niceDate(new Date(s).toLocaleDateString('en-CA', { timeZone: data.app.tz }));
  const row = (p, named) => (
    <article key={p.id} className={cx('post', p.pinned && 'pinned')}>
      <header>{p.pinned && <Pin size={15} aria-label="Pinned" />}<b>{p.title}</b><span className="mini-actions">{lead && <DoBtn icon={p.pinned ? PinOff : Pin} tip={p.pinned ? 'Unpin' : 'Pin to the top'} run={async () => { await act('group.post', { id: p.id, pin: !p.pinned }); await load(); }} />}{p.user_id === me && <Btn icon={Pencil} tip="Edit" onClick={() => setEdit(p)} />}{(p.user_id === me || lead) && <Btn icon={Trash2} tip="Delete" onClick={() => setAsk({ title: `Delete ${p.title}?`, yes: 'Delete', onYes: async () => { await act('group.post.delete', { id: p.id }, { ok: 'Deleted' }); await load(); } })} />}</span></header>
      {p.body && <p className="pre">{p.body}</p>}
      <LinkButtons links={p.links} />
      <small className="muted">{named && `${p.nickname}, `}{day(p.created_at)}{p.updated_at && ', edited'}</small>
    </article>
  );
  const top = (list || []).filter((p) => p.pinned);
  const rest = (list || []).filter((p) => !p.pinned);
  const people = [...new Map(rest.map((p) => [p.user_id, p])).values()].map((p) => ({ id: p.user_id, name: p.name, role: p.user_id === g.leader_id && 'Leader', l: rest.filter((x) => x.user_id === p.user_id) }));
  return (
    <Section title={t('groups.posts')} tip={t('groups.posts.tip')} actions={<Btn kind="primary" icon={Megaphone} onClick={() => setEdit({})}>Add</Btn>}>
      {rest.length > 1 && <div className="bar"><Seg label="Group by" value={by} onChange={(v) => { setBy(v); store.set('posts.by', v); }} options={[['person', 'By person'], ['new', 'Newest first']]} /></div>}
      {!list && <p className="muted">Loading</p>}
      {list && !list.length && <Empty>Nothing yet. Share a link, a decision or a meeting time.</Empty>}
      {!!top.length && <div className="posts">{top.map((p) => row(p, true))}</div>}
      {by === 'new' ? <div className="posts">{rest.map((p) => row(p, true))}</div> : people.map((x) => <div key={x.id} className="posts person"><h3><span className="face c-slate">{x.name.slice(0, 1)}</span>{x.name}{x.role && <span className="state amber">{x.role}</span>}<span className="muted">{x.l.length}</span></h3>{x.l.map((p) => row(p))}</div>)}
      {edit && <PostDialog g={g} p={edit} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await load(); }} />}
      {ask}
    </Section>
  );
}
function PostDialog({ g, p, onClose, onSaved }) {
  const { act, t } = useApp();
  const [v, set] = useState({ title: '', body: '', notify: true, ...p, links: p.links || [] });
  const [error, setError] = useState('');
  const up = (k) => (x) => { setError(''); set({ ...v, [k]: x }); };
  const save = async () => { const r = await act('group.post', { ...v, pin: undefined, group_id: g.id }, { silent: true, ok: p.id ? 'Saved' : 'Added for the group' }); if (r?.error) setError(r.error); else if (r) onSaved(); };
  return (
    <Dialog title={p.id ? 'Edit announcement' : `Tell Group ${g.number}`} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" run={save}>{p.id ? 'Save' : 'Add'}</DoBtn></>}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form">
        <Field k="form.post.title" wide need><Input value={v.title} onChange={up('title')} maxLength={120} /></Field>
        <Field k="form.post.body" wide><Area rows={5} value={v.body} onChange={up('body')} /></Field>
        <Field k="form.post.links" wide group><LinkRows value={v.links} onChange={up('links')} hint={t('form.post.links.hint')} /></Field>
        {!p.id && <div className="field wide"><Check2 checked={v.notify} onChange={up('notify')}>Notify the group</Check2></div>}
      </div>
    </Dialog>
  );
}
function Invite({ g, c, onClose, act }) {
  const people = usePeople();
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const inside = new Set(g.members.filter((m) => m.status !== 'asked').map((m) => m.user_id));
  const list = (people || []).filter((p) => !inside.has(p.id) && (c.kind === 'core' || p.picks.includes(c.id)) && (!q || `${p.name} ${p.nickname} ${p.class_id}`.toLowerCase().includes(q)));
  return <Dialog title="Invite classmates" onClose={onClose}><Input value={find} onChange={setFind} placeholder="Search by name or class ID" aria-label="Search people" /><div className="invites">{list.map((p) => <div key={p.id} className="gperson"><span><b>{p.name}</b><small>{p.class_id}</small></span><DoBtn run={() => act('group.invite', { user_id: p.id }, 'Invited')}>Invite</DoBtn></div>)}</div>{people && !list.length && <Empty>Nobody else in this course matches.</Empty>}</Dialog>;
}
function Prep({ g, due, has, onClose, act }) {
  const { today } = useApp();
  const [v, set] = useState({ due: due || '', nights: 3, start: '21:00', minutes: 90, parts: '', link: '', room: '', notify: true });
  const up = (k) => (x) => set({ ...v, [k]: x });
  return (
    <Dialog title={`Night prep for Group ${g.number}`} onClose={onClose} foot={<>{has && <DoBtn kind="quiet" run={async () => { if (await act('group.prep', { remove: true }, 'Night prep removed')) onClose(); }}>Remove all nights</DoBtn>}<Btn onClick={onClose}>Cancel</Btn><DoBtn kind="primary" icon={Moon} run={async () => { if (await act('group.prep', v, 'Night prep is in everyone\'s routine')) onClose(); }}>{has ? 'Plan again' : 'Plan the nights'}</DoBtn></>}>
      <p className="muted">Every member gets these nights in their routine with the tag Group. Their own study plan moves out of the way.</p>
      <div className="form">
        <Field k="form.prep.due" need><Input type="date" min={addDays(today, 1)} value={v.due} onChange={up('due')} /></Field>
        <Field k="form.prep.start" need><Input type="time" value={v.start} onChange={up('start')} /></Field>
        <Field k="form.prep.nights" group><Num label="Nights" value={v.nights} max={21} onChange={up('nights')} unit={v.nights === 1 ? 'night' : 'nights'} /></Field>
        <Field k="form.prep.minutes" group><Num label="Minutes" value={v.minutes} min={15} max={360} step={15} onChange={up('minutes')} unit="min" /></Field>
        <Field k="form.prep.parts" wide><Area rows={4} value={v.parts} onChange={up('parts')} /></Field>
        <Field k="form.prep.room"><Input value={v.room} onChange={up('room')} /></Field>
        <Field k="form.prep.link"><Input type="url" value={v.link} onChange={up('link')} /></Field>
        <div className="field wide"><Check2 checked={v.notify} onChange={up('notify')}>Notify the group</Check2></div>
      </div>
      {has && <p className="muted small">This replaces the nights that are already planned.</p>}
    </Dialog>
  );
}

/** CR view: every group of the semester. */
export function GroupDesk({ m }) {
  const { act } = useApp();
  const w = useWorld(m);
  const [list, load] = useGroups(m.semester_id);
  const [ask, setAsk] = useAsk();
  const run = async (a, p, ok) => { if (await act(a, p, { ok })) await load(); };
  if (!list) return <p className="muted">Loading</p>;
  const need = m.items.filter((i) => i.group_work);
  return (
    <>
      <p className="muted">Groups number themselves. Change a number here, and if another group has it, the two swap.</p>
      {!need.length && <p className="hintbar">No assignment is marked as group work yet. When you add an assignment, term paper or presentation, choose Group.</p>}
      {!list.length && <Empty>No groups yet.</Empty>}
      {m.courses.map((c) => { const l = list.filter((g) => g.course_id === c.id); return l.length ? <Section key={c.id} title={<Course c={c} long />}><div className="tablewrap"><table className="cards-sm"><thead><tr><th>Number</th><th>Members</th><th>Leader</th><th>For</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{l.map((g) => <tr key={g.id}><td><input className="input tiny" type="number" min={1} defaultValue={g.number} key={g.number} aria-label={`Number of group ${g.number}`} onBlur={(e) => Number(e.target.value) !== g.number && run('group.number', { id: g.id, number: e.target.value }, 'Number changed')} /> {g.name}</td><td>{members(g).map((x) => x.name).join(', ')} <span className="muted">({members(g).length} of {g.max_size})</span></td><td><Select aria-label="Leader" value={g.leader_id} onChange={(user_id) => run('group.leader', { id: g.id, user_id }, 'Leader changed')} options={members(g).map((x) => [x.user_id, x.nickname])} /></td><td>{g.item_id ? w.item.get(g.item_id)?.title || 'One assignment' : 'All group work'}</td><td><Btn icon={Trash2} tip="Delete group" onClick={() => setAsk({ title: `Delete Group ${g.number}?`, body: 'Its announcements, deadlines and night prep are removed for every member.', yes: 'Delete group', onYes: () => run('group.delete', { id: g.id }, 'Group deleted') })} /></td></tr>)}</tbody></table></div></Section> : null; })}
      {ask}
    </>
  );
}
export { canManage };
