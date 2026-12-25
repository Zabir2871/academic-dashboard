'use client';
// The dashboard: everything on one screen. What does not fit is behind "See more".
import { useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin, Megaphone, Pin } from 'lucide-react';
import { go, useApp, useWorld } from './store.jsx';
import { MarkStrip } from './Marks.jsx';
import { Btn, CrTag, Dialog, DoneBox, Empty, EventName, Fit, Help, Tag, Times, cx } from './ui.jsx';
import { DAYS, DAYS_SHORT, MONTHS, addDays, diffDays, duration, holidayOn, lanes, niceDate, toMin, weekdayOf } from '../shared/schedule.js';
import { TodoAdd, TodoRow } from './Lists.jsx';
import { MissedBar, PartTicks, SessionName, SessionRow } from './Study.jsx';
import { isMissed, partsOf, planActive } from '../shared/planner.js';
import { Agenda } from './Routine.jsx';

export default function Home() {
  const { data, today, time, t } = useApp();
  const w = useWorld();
  const [off, setOff] = useState(1); // the sheet on top: tomorrow
  const [missed, setMissed] = useState(false);
  const day = addDays(today, off);
  const upcoming = w.occ(today, addDays(today, 30)).filter((o) => w.isTask(o) && !o.cancelled && !w.done(o));
  const study = data.sessions.filter((s) => s.date === today);
  const lost = data.me.study?.auto && (data.me.study.missed || 'ask') === 'ask' ? data.sessions.filter((s) => s.date >= addDays(today, -3) && isMissed(s, today, time)).length : 0;
  const todos = data.todos.filter((x) => x.status !== 'done' && x.status !== 'hold');
  const news = data.announcements.filter((a) => a.pinned || diffDays(a.created_at.slice(0, 10), today) <= 7);
  return (
    <div className={cx('page home', (news.length > 0) && 'has-news')}>
      {!!news.length && <a className="newsbar" href={`#/announcements/${news[0].id}`}>{news[0].pinned ? <Pin size={16} aria-hidden /> : <Megaphone size={16} aria-hidden />}<b>{news[0].title}</b><span>{news[0].body}</span>{news.length > 1 && <em>{news.length - 1} more</em>}</a>}
      <Sheet day={day} off={off} setOff={setOff} w={w} />
      <Tile name="week" title={t('home.week')} tip={t('home.week.tip')} href="#/routine" link="Routine"><Week7 w={w} onPick={(d) => setOff(diffDays(today, d))} active={day} /></Tile>
      <div className="tiles">
        <Tile name="study" n={study.length * 1.3} title={t('home.study')} tip={t('home.study.tip')} href="#/study" link="Plan" extra={lost > 0 && <button type="button" className="linkish late" onClick={() => setMissed(true)}>{lost} missed</button>}>
          <Fit items={study} title={t('home.study')} render={(s) => <SessionRow s={s} w={w} />} empty={<Empty>{planActive(data.me.study) ? 'Nothing planned for today.' : <>No study plan yet. <a href="#/study">Set up auto plan</a></>}</Empty>} />
        </Tile>
        <Tile name="soon" n={upcoming.length} title={t('home.upcoming')} tip={t('home.upcoming.tip')} href="#/routine/exams" link="All">
          <Fit items={upcoming} title={t('home.upcoming')} render={(o) => <UpRow o={o} w={w} />} empty={<Empty>Nothing in the next 30 days.</Empty>} />
        </Tile>
        <Tile name="todo" n={todos.length + 1} title={t('home.todos')} tip={t('home.todos.tip')} href="#/todos" link="All">
          <TodoAdd />
          <Fit items={todos} title={t('home.todos')} render={(x) => <TodoRow todo={x} w={w} />} empty={<Empty>Your list is empty.</Empty>} />
        </Tile>
        <MarkStrip />
      </div>
      {missed && <Dialog title="Missed study time" onClose={() => setMissed(false)}>{lost ? <MissedBar /> : <p>All sorted. Your next sessions are updated.</p>}</Dialog>}
    </div>
  );
}
const Tile = ({ name, title, tip, href, link, extra, n, children }) => <section className={'tile tile-' + name} style={n === undefined ? undefined : { '--grow': Math.min(6, n) + 2 }}><header className="section-head"><h2>{title}</h2><Help text={tip} />{extra}<a href={href}>{link}</a></header>{children}</section>;

/** The tear-off calendar sheet. */
function Sheet({ day, off, setOff, w }) {
  const { data, today, t } = useApp();
  const list = w.occ(day, day);
  const study = data.sessions.filter((s) => s.date === day && s.start_time);
  // classes, personal plans and study time together, in the order of the day
  const rows = [...list.map((o) => ({ key: o.key, o, at: o.start || '00:00' })), ...study.map((s) => ({ key: 's' + s.id, s, at: s.start_time }))].sort((a, b) => a.at.localeCompare(b.at));
  const live = list.filter((o) => !o.cancelled);
  const hol = holidayOn(data.holidays, data.me.semester_id, day);
  const sem = data.semesters.find((s) => s.id === data.me.semester_id);
  const finals = sem?.finals_from && day >= sem.finals_from && day <= (sem.finals_until || sem.finals_from);
  const [y, m, d] = day.split('-').map(Number);
  const label = off === 0 ? 'Today' : off === 1 ? 'Tomorrow' : off === -1 ? 'Yesterday' : off > 0 ? `In ${off} days` : `${-off} days ago`;
  const classes = live.filter((o) => o.tag?.kind === 'class');
  const next = !live.length ? w.occ(addDays(day, 1), addDays(day, 21)).find((o) => !o.cancelled && !o.personal) : null;
  const weekend = weekdayOf(day) === 5 || weekdayOf(day) === 6;
  return (
    <section className="sheet" aria-label={`${label}, ${niceDate(day, { short: false })}`}>
      <div className={cx('leaf', (hol || weekend) && 'off')} key={day}>
        <span className="leaf-label">{label}</span>
        <span className="leaf-num">{d}</span>
        <span className="leaf-day">{DAYS[weekdayOf(day)]}</span>
        <span className="leaf-month">{MONTHS[m - 1]} {y}</span>
        <div className="leaf-nav"><Btn icon={ChevronLeft} tip="Day before" onClick={() => setOff(off - 1)} />{off !== 1 && <button type="button" className="linkish" onClick={() => setOff(1)}>Tomorrow</button>}{off === 1 && <button type="button" className="linkish" onClick={() => setOff(0)}>Today</button>}<Btn icon={ChevronRight} tip="Day after" onClick={() => setOff(off + 1)} /></div>
      </div>
      <div className="day">
        <p className="day-sum">{finals && <span className="state red">Finals week </span>}{hol ? <b>{hol.title}</b> : classes.length ? <><b>{classes.length} {classes.length === 1 ? 'class' : 'classes'}</b> from {w.clock(classes[0].start)}{classes.at(-1).end && ` until ${w.clock(classes.reduce((a, o) => (o.end > a ? o.end : a), '00:00'))}`}</> : <b>{live.length ? 'No classes' : t('home.free')}</b>}{next && <> <button type="button" className="linkish next-link" onClick={() => setOff(diffDays(today, next.date))}>Next: {w.name(next, true)}, {niceDate(next.date)}</button></>}</p>
        <Fit items={rows} title={`${label}, ${niceDate(day, { short: false })}`} render={({ o, s }) => (o ? <Entry o={o} w={w} /> : <StudyEntry s={s} w={w} />)} />
      </div>
    </section>
  );
}
function StudyEntry({ s, w }) {
  const { today } = useApp();
  const c = w.course.get(s.course_id);
  return (
    <div className={cx('entry study', s.done && 'done', c && 'c-' + c.color)}>
      <a className="entry-link" href="#/study"><Times stack date={s.date} start={s.start_time} end={s.end_time} /><span className="entry-body"><span className="entry-name"><SessionName s={s} w={w} /></span><span className="entry-meta"><span>{partsOf(s).map((p) => `${p.label} ${duration(p.min)}`).join(', ')}</span>{s.auto && <span className="auto">Auto</span>}{s.carry && <span className="auto carry">Catch-up</span>}</span></span></a>
      {s.date <= today && <PartTicks s={s} />}
    </div>
  );
}
export function Entry({ o, w, showDate }) {
  const { today, time } = useApp();
  const note = w.notes.get(o.key);
  const current = o.date === today && o.start <= time && o.end > time && !o.cancelled;
  const g = o.group_id && w.group.get(o.group_id);
  return (
    <div className={cx('entry', 'c-' + w.colour(o), o.cancelled && 'cancelled', current && 'current', w.done(o) && 'checked')}>
      <span className="entry-check"><DoneBox o={o} w={w} /></span>
      <a className="entry-link" href={`#/item/${o.item_id}/${o.orig_date}`}>
        <span>{showDate && <b>{niceDate(o.date)}</b>}<Times stack date={o.date} start={o.start} end={o.end} /></span>
        <span className="entry-body">
          <span className="entry-name"><EventName o={o} w={w} long /></span>
          <span className="entry-meta">{o.room && <span><MapPin size={13} aria-hidden />{o.room}</span>}{o.tag?.kind === 'class' && o.course?.instructor && <span>{o.course.instructor}</span>}{o.personal && <span>Only you</span>}{g && <span>Group {g.number}</span>}{o.item.group_work && <span>Group work</span>}{note && <span>Notes written</span>}</span>
        </span>
      </a>
      <span className="entry-tags"><CrTag cr={w.crOf(o.item)} />{current && <span className="state green">Now</span>}{o.cancelled && <span className="state red">Cancelled</span>}{o.changed && !o.cancelled && <span className="state amber">Moved</span>}{(o.tag?.kind !== 'class' || o.personal) && <Tag tag={o.tag} />}</span>
    </div>
  );
}

/** Seven leaves with blocks drawn to scale; short names on phones. */
function Week7({ w, onPick, active }) {
  const { data, today, t } = useApp();
  const [all7, setAll] = useState(false);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));
  const all = w.occ(days[0], days[6]).filter((o) => !o.cancelled);
  const study = data.sessions.filter((s) => s.date >= days[0] && s.date <= days[6]);
  const timed = all.filter((o) => o.start && o.end);
  const lo = Math.min(9 * 60, ...timed.map((o) => toMin(o.start)));
  const hi = Math.max(16 * 60, ...timed.map((o) => toMin(o.end)));
  return (
    <div className="weekbox">
      <div className="leaves">
        {days.map((d) => {
          const list = all.filter((o) => o.date === d);
          const mins = study.filter((s) => s.date === d && s.start_time).reduce((n, s) => n + toMin(s.end_time) - toMin(s.start_time), 0);
          const hol = holidayOn(data.holidays, data.me.semester_id, d);
          return (
            <button type="button" key={d} className={cx('mini', d === active && 'on')} onClick={() => onPick(d)} aria-label={`${niceDate(d, { short: false })}: ${list.map((o) => w.name(o)).join(', ') || hol?.title || 'free'}`}>
              <span className="mini-head"><span>{DAYS_SHORT[weekdayOf(d)]}</span><b>{Number(d.slice(8))}</b></span>
              <span className="mini-body">
                {lanes(list.filter((o) => o.start && o.end).map((o) => ({ o, a: toMin(o.start), b: toMin(o.end) }))).map(({ o, lane, of }) => <span key={o.key} className={cx('blk', 'c-' + w.colour(o), w.isTask(o) && 'task')} style={{ '--y': (toMin(o.start) - lo) / (hi - lo), '--h': (toMin(o.end) - toMin(o.start)) / (hi - lo), '--l': lane / of, '--w': 1 / of }}>{o.course ? w.short(o.course) : w.name(o)}</span>)}
                {!list.length && <span className="mini-free">{hol ? hol.title : 'Free'}</span>}
              </span>
              <span className="mini-foot">{list.filter((o) => !o.end).map((o) => <span key={o.key} className={cx('due', 'c-' + w.colour(o))}>{w.name(o)}</span>)}{mins > 0 && <span className="mins">{duration(mins)}</span>}</span>
            </button>
          );
        })}
      </div>
      <button type="button" className="seemore" onClick={() => setAll(true)}>See all 7 days</button>
      {all7 && <Dialog wide title={t('home.week')} onClose={() => setAll(false)}><div onClick={(e) => { if (e.target.closest('a')) setAll(false); }}><Agenda w={w} from={days[0]} to={days[6]} /></div></Dialog>}
    </div>
  );
}

function UpRow({ o, w }) {
  const { today } = useApp();
  const n = diffDays(today, o.date);
  return (
    <div className={cx('up', 'c-' + w.colour(o))}>
      <DoneBox o={o} w={w} />
      <a href={`#/item/${o.item_id}/${o.orig_date}`}>
        <span className={cx('up-days', n <= 1 && 'hot')}>{n === 0 ? <small className="today">Today</small> : <><b>{n}</b><small>{n === 1 ? 'day' : 'days'}</small></>}</span>
        <span className="up-body"><span><EventName o={o} w={w} /></span><small>{niceDate(o.date)}, <Times date={o.date} start={o.start} end={o.end} /></small></span>
        <Tag tag={o.tag} />
      </a>
    </div>
  );
}
export { go };
