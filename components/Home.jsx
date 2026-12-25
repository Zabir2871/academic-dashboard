'use client';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin, Plus } from 'lucide-react';
import { go, useApp, useWorld } from './store.jsx';
import { Btn, Check2, Empty, Section, Tag, cx } from './ui.jsx';
import { DAYS, DAYS_SHORT, MONTHS, addDays, diffDays, duration, holidayOn, lanes, niceDate, toMin, weekdayOf } from '../shared/schedule.js';
import { TodoAdd, TodoRow } from './Lists.jsx';
import { SessionRow } from './Study.jsx';

export default function Home() {
  const { data, today, t } = useApp();
  const w = useWorld();
  const [off, setOff] = useState(1); // the sheet on top: tomorrow
  const day = addDays(today, off);
  return (
    <div className="page home">
      <div className="home-main">
        <Sheet day={day} off={off} setOff={setOff} w={w} />
        <Section title={t('home.week')} tip={t('home.week.tip')} className="week-sec"><Week7 w={w} onPick={(d) => { setOff(diffDays(today, d)); document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' }); }} active={day} /></Section>
      </div>
      <aside className="home-side">
        <Upcoming w={w} />
        <StudyToday w={w} />
        <Section title={t('home.todos')} tip={t('home.todos.tip')} actions={<a href="#/todos">All</a>}>
          <TodoAdd />
          <div className="list">{data.todos.filter((x) => x.status !== 'done' && x.status !== 'hold' && (!x.due_date || x.due_date <= addDays(today, 7))).slice(0, 6).map((x) => <TodoRow key={x.id} todo={x} w={w} />)}</div>
        </Section>
      </aside>
    </div>
  );
}

/** The tear-off calendar sheet. */
function Sheet({ day, off, setOff, w }) {
  const { data, today, time, t } = useApp();
  const list = w.occ(day, day);
  const study = data.sessions.filter((s) => s.date === day && s.start_time);
  // classes, personal plans and study time together, in the order of the day
  const rows = [...list.map((o) => ({ o, at: o.start || '00:00', end: o.end })), ...study.map((s) => ({ s, at: s.start_time, end: s.end_time }))].sort((a, b) => a.at.localeCompare(b.at));
  const live = list.filter((o) => !o.cancelled);
  const hol = holidayOn(data.holidays, data.me.semester_id, day);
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
        <div className="leaf-nav"><Btn icon={ChevronLeft} tip="Day before" onClick={() => setOff(off - 1)} />{off !== 1 && <button type="button" className="linkish" onClick={() => setOff(1)}>Tomorrow</button>}<Btn icon={ChevronRight} tip="Day after" onClick={() => setOff(off + 1)} /></div>
      </div>
      <div className="day">
        <p className="day-sum">{hol ? <b>{hol.title}</b> : classes.length ? <><b>{classes.length} {classes.length === 1 ? 'class' : 'classes'}</b> from {w.clock(classes[0].start)}{classes.at(-1).end && ` until ${w.clock(classes.reduce((a, o) => (o.end > a ? o.end : a), '00:00'))}`}</> : <b>{live.length ? 'No classes' : t('home.free')}</b>}</p>
        <ol className="entries">
          {rows.map(({ o, s, at }, i) => {
            const prev = rows[i - 1];
            const gap = o && prev?.o && prev.end && o.start ? toMin(at) - toMin(prev.end) : 0;
            if (s) return <li key={'s' + s.id}><a className={cx('entry study', s.done && 'done')} href="#/study"><span className="entry-time"><b>{w.clock(s.start_time)}</b><span>{w.clock(s.end_time)}</span></span><span className="entry-body"><span className="entry-name">{s.title}</span><span className="entry-meta">Study time</span></span><span className="entry-tags" /></a></li>;
            const current = day === today && o.start <= time && o.end > time && !o.cancelled;
            return (
              <li key={o.key}>
                {gap >= 30 && <span className="gap">{duration(gap)} free</span>}
                <Entry o={o} w={w} current={current} />
              </li>
            );
          })}
        </ol>
        {next && <button type="button" className="next-class" onClick={() => setOff(diffDays(today, next.date))}>Next: {w.name(next, true)}, {niceDate(next.date)} at {w.clock(next.start) || 'any time'}</button>}
      </div>
    </section>
  );
}
export function Entry({ o, w, current, showDate }) {
  const note = w.notes.get(o.key);
  return (
    <a className={cx('entry', 'c-' + w.colour(o), o.cancelled && 'cancelled', current && 'current')} href={`#/item/${o.item_id}/${o.orig_date}`}>
      <span className="entry-time">{showDate && <b>{niceDate(o.date)}</b>}{o.start ? <><b>{w.clock(o.start)}</b>{o.end && <span>{w.clock(o.end)}</span>}</> : <b>Any time</b>}</span>
      <span className="entry-body">
        <span className="entry-name">{w.name(o, true)}</span>
        <span className="entry-meta">{o.room && <span><MapPin size={13} aria-hidden />{o.room}</span>}{o.tag?.kind === 'class' && o.course?.instructor && <span>{o.course.instructor}</span>}{o.personal && <span>Only you</span>}{note && <span>Notes written</span>}</span>
      </span>
      <span className="entry-tags">{current && <span className="state green">Now</span>}{o.cancelled && <span className="state red">Cancelled</span>}{o.changed && !o.cancelled && <span className="state amber">Moved</span>}{(o.tag?.kind !== 'class' || o.personal) && <Tag tag={o.tag} />}</span>
    </a>
  );
}

/** Seven leaves: blocks drawn to scale on desktop, a compact list on phones. */
function Week7({ w, onPick, active }) {
  const { data, today } = useApp();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));
  const all = w.occ(days[0], days[6]).filter((o) => !o.cancelled);
  const study = data.sessions.filter((s) => s.date >= days[0] && s.date <= days[6]);
  const timed = all.filter((o) => o.start && o.end);
  const lo = Math.min(9 * 60, ...timed.map((o) => toMin(o.start)));
  const hi = Math.max(16 * 60, ...timed.map((o) => toMin(o.end)));
  return (
    <div className="leaves">
      {days.map((d) => {
        const list = all.filter((o) => o.date === d);
        const mins = study.filter((s) => s.date === d && s.start_time).reduce((n, s) => n + toMin(s.end_time) - toMin(s.start_time), 0);
        const hol = holidayOn(data.holidays, data.me.semester_id, d);
        return (
          <button type="button" key={d} className={cx('mini', d === active && 'on', !list.length && 'free')} onClick={() => onPick(d)} aria-label={`${niceDate(d, { short: false })}: ${list.map((o) => w.name(o)).join(', ') || hol?.title || 'free'}`}>
            <span className="mini-head"><span>{DAYS_SHORT[weekdayOf(d)]}</span><b>{Number(d.slice(8))}</b></span>
            <span className="mini-body">
              {lanes(list.filter((o) => o.start && o.end).map((o) => ({ o, a: toMin(o.start), b: toMin(o.end) }))).map(({ o, lane, of }) => <span key={o.key} className={cx('blk', 'c-' + w.colour(o), w.isTask(o) && 'task')} style={{ '--y': (toMin(o.start) - lo) / (hi - lo), '--h': (toMin(o.end) - toMin(o.start)) / (hi - lo), '--l': lane / of, '--w': 1 / of }}>{w.name(o)}</span>)}
              {!list.length && <span className="mini-free">{hol ? hol.title : 'Free'}</span>}
            </span>
            <span className="mini-foot">{list.filter((o) => !o.end && o.start).concat(list.filter((o) => !o.start)).map((o) => <span key={o.key} className={cx('due', 'c-' + w.colour(o))}>{w.name(o)}</span>)}{mins > 0 && <span className="mins">{duration(mins)} study</span>}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Upcoming({ w, limit = 6 }) {
  const { today, t } = useApp();
  const list = w.occ(today, addDays(today, 30)).filter((o) => w.isTask(o) && !o.cancelled && !w.done(o));
  return (
    <Section title={t('home.upcoming')} tip={t('home.upcoming.tip')} actions={<a href="#/routine/exams">All</a>}>
      {!list.length && <Empty>Nothing in the next 30 days.</Empty>}
      <div className="list">
        {list.slice(0, limit).map((o) => {
          const n = diffDays(today, o.date);
          return (
            <a key={o.key} className="up" href={`#/item/${o.item_id}/${o.orig_date}`}>
              <span className={cx('up-days', n <= 1 && 'hot')}>{n === 0 ? <small>Today</small> : <><b>{n}</b><small>{n === 1 ? 'day' : 'days'}</small></>}</span>
              <span className="up-body"><span>{w.name(o)}</span><small>{niceDate(o.date)}, {w.clock(o.start) || 'any time'}</small></span>
              <Tag tag={o.tag} />
            </a>
          );
        })}
      </div>
    </Section>
  );
}
function StudyToday({ w }) {
  const { data, today, t } = useApp();
  const list = data.sessions.filter((s) => s.date === today);
  const on = data.me.study?.auto;
  return (
    <Section title={t('home.study')} tip={t('home.study.tip')} actions={<a href="#/study">Plan</a>}>
      {list.length ? <div className="list">{list.map((s) => <SessionRow key={s.id} s={s} w={w} />)}</div> : <Empty action={!on && <Btn onClick={() => go('study')}>Set up auto plan</Btn>}>{on ? 'Nothing planned for today.' : 'No study plan yet.'}</Empty>}
    </Section>
  );
}
export { Check2, Plus };
