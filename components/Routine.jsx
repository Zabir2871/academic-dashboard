'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { go, store, useApp, useWorld } from './store.jsx';
import { Btn, CrTag, DoneBox, Empty, EventName, Page, Seg, Tag, Times, cx } from './ui.jsx';
import { DAYS_SHORT, addDays, diffDays, holidayOn, lanes, niceDate, relativeDay, startOfWeek, toMin, toTime, weekdayOf } from '../shared/schedule.js';
import { Entry } from './Home.jsx';
import { ItemForm } from './Item.jsx';

export default function Routine({ view: asked }) {
  const { data, today, t } = useApp();
  const w = useWorld();
  const [view, setView] = useState(asked === 'exams' ? 'exams' : store.get('routine.view') || 'week');
  useEffect(() => { if (asked === 'exams') setView('exams'); }, [asked]);
  const [show, setShow] = useState('all');
  const [week, setWeek] = useState(startOfWeek(today, data.app.week_start));
  const [day, setDay] = useState(today);
  const [add, setAdd] = useState(null);
  const pick = (v) => { setView(v); if (v !== 'exams') store.set('routine.view', v); if (asked) go('routine'); };
  const keep = (o) => show === 'all' || (show === 'mine') === (o.personal || !!o.group_id);
  const move = (n) => { const next = addDays(week, n * 7); setWeek(next); setDay(addDays(day, n * 7)); };
  const list = w.occ(week, addDays(week, 6)).filter(keep);
  const thisWeek = startOfWeek(today, data.app.week_start);
  return (
    <Page title={t('routine.title')} tip={t('routine.tip')} actions={<Btn kind="primary" icon={Plus} onClick={() => setAdd({ date: view === 'week' ? day : today })}>Add my own</Btn>}>
      <div className="bar">
        <Seg label="View" value={view} onChange={pick} options={[['week', 'Week'], ['list', 'List'], ['exams', 'Exams']]} />
        {view !== 'exams' && <Seg label="Show" value={show} onChange={setShow} options={[['all', 'All'], ['class', 'Class'], ['mine', 'Mine']]} />}
        {view !== 'exams' && <div className="stepper"><Btn icon={ChevronLeft} tip="Week before" onClick={() => move(-1)} /><button type="button" className="linkish" onClick={() => { setWeek(thisWeek); setDay(today); }}>{week === thisWeek ? 'This week' : `${niceDate(week, { weekday: false })} to ${niceDate(addDays(week, 6), { weekday: false })}`}</button><Btn icon={ChevronRight} tip="Week after" onClick={() => move(1)} /></div>}
      </div>
      {view === 'week' && <WeekGrid w={w} week={week} list={list} day={day} setDay={setDay} study={show !== 'class' ? data.sessions : []} onSlot={(date, start) => setAdd({ date, start_time: start, end_time: toTime(Math.min(1439, toMin(start) + 60)) })} />}
      {view === 'list' && <Agenda w={w} from={week < today && week === thisWeek ? today : week} to={addDays(week, week === thisWeek ? 13 : 6)} keep={keep} />}
      {view === 'exams' && <Board w={w} />}
      {add && <ItemForm personal date={add.date} preset={{ start_time: add.start_time || '', end_time: add.end_time || '' }} onClose={() => setAdd(null)} onSaved={() => setAdd(null)} />}
    </Page>
  );
}

/** The week as a timetable. On phones it shows one day at a time under a strip of days. */
export function WeekGrid({ w, week, list, day, setDay, study = [], onSlot, onOpen, manage }) {
  const { data, today, time } = useApp();
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const ses = study.filter((s) => s.date >= week && s.date <= days[6] && s.start_time);
  const timed = list.filter((o) => o.start);
  const starts = [...timed.map((o) => toMin(o.start)), ...ses.map((s) => toMin(s.start_time))];
  const ends = [...timed.map((o) => toMin(o.end || o.start) + (o.end ? 0 : 30)), ...ses.map((s) => toMin(s.end_time))];
  const lo = Math.floor(Math.min(8 * 60, ...starts) / 60) * 60;
  const hi = Math.min(1440, Math.ceil(Math.max(17 * 60, ...ends) / 60) * 60);
  const hours = Array.from({ length: (hi - lo) / 60 }, (_, i) => lo + i * 60);
  const open = (o) => (onOpen ? onOpen(o) : go(`item/${o.item_id}/${o.orig_date}`));
  const scroller = useRef(null);
  return (
    <div className="tt" style={{ '--hours': hours.length }}>
      <div className="tt-days">
        <span className="tt-corner" />
        {days.map((d) => (
          <button type="button" key={d} aria-pressed={d === day} className={cx(d === today && 'today', d === day && 'on')} onClick={() => setDay(d)}>
            <span>{DAYS_SHORT[weekdayOf(d)]}</span>{manage !== 'fixed' && <b>{Number(d.slice(8))}</b>}
            <i>{list.filter((o) => o.date === d && !o.cancelled).slice(0, 4).map((o) => <em key={o.key} className={'c-' + w.colour(o)} />)}</i>
          </button>
        ))}
      </div>
      <div className="tt-body" ref={scroller}>
        <div className="tt-hours" aria-hidden>{hours.map((h) => <span key={h}>{w.clock(toTime(h)).replace(':00', '')}</span>)}</div>
        {days.map((d) => {
          const hol = holidayOn(w.src.holidays, w.src.semester_id ?? data.me.semester_id, d);
          const blocks = lanes([
            ...timed.filter((o) => o.date === d).map((o) => ({ o, a: toMin(o.start), b: o.end ? toMin(o.end) : Math.min(1440, toMin(o.start) + 30) })),
            ...ses.filter((s) => s.date === d).map((s) => ({ s, a: toMin(s.start_time), b: toMin(s.end_time) })),
          ]);
          return (
            <div key={d} className={cx('tt-col', d === day && 'on', d === today && 'today', hol && 'hol')} onClick={(e) => { if (!onSlot || e.target !== e.currentTarget) return; const r = e.currentTarget.getBoundingClientRect(); onSlot(d, toTime(Math.floor((lo + ((e.clientY - r.top) / r.height) * (hi - lo)) / 30) * 30)); }}>
              {hol && <span className="tt-hol">{hol.title}</span>}
              {list.filter((o) => o.date === d && !o.start).map((o) => <button type="button" key={o.key} className={cx('tt-any', 'c-' + w.colour(o))} onClick={() => open(o)}>{w.name(o)}</button>)}
              {blocks.map((x) => {
                const style = { '--y': (x.a - lo) / (hi - lo), '--h': (x.b - x.a) / (hi - lo), '--l': x.lane / x.of, '--w': 1 / x.of };
                if (x.s) return <a key={'s' + x.s.id} href="#/study" className={cx('tt-block study', x.s.done && 'done')} style={style} title={x.s.title}><b>{x.s.title}</b></a>;
                const o = x.o;
                return <button type="button" key={o.key} className={cx('tt-block', 'c-' + w.colour(o), w.isTask(o) && 'task', o.cancelled && 'cancelled', o.changed && 'moved', x.b - x.a < 60 && 'slim')} style={style} onClick={() => open(o)} aria-label={`${w.name(o, true)}, ${w.span(o.start, o.end)}${o.cancelled ? ', cancelled' : ''}`}><b>{w.name(o)}{w.done(o) && ' ✓'}</b><Times date={o.date} start={o.start} end={o.end} />{o.room && <span>{o.room}</span>}{w.crOf(o.item) && <span className="by">{w.crOf(o.item).label || w.crOf(o.item).nickname}</span>}{(o.changed || o.cancelled) && <span className="mark">{o.cancelled ? 'Cancelled' : 'Moved'}</span>}</button>;
              })}
              {d === today && toMin(time) >= lo && toMin(time) <= hi && <i className="nowline" style={{ '--y': (toMin(time) - lo) / (hi - lo) }} />}
            </div>
          );
        })}
      </div>
      {onSlot && <p className="muted small tt-note">Tap an empty time to add something there.</p>}
    </div>
  );
}

export function Agenda({ w, from, to, keep = () => true, onOpen }) {
  const { today } = useApp();
  const list = w.occ(from, to).filter(keep);
  const days = [...new Set(list.map((o) => o.date))];
  if (!days.length) return <Empty>Nothing on these days.</Empty>;
  return <div className="agenda">{days.map((d) => <section key={d}><h2>{niceDate(d, { short: false })} <span className="muted">{relativeDay(d, today)}</span></h2><ol className="entries">{list.filter((o) => o.date === d).map((o) => <li key={o.key} onClickCapture={onOpen ? (e) => { e.preventDefault(); onOpen(o); } : undefined}><Entry o={o} w={w} /></li>)}</ol></section>)}</div>;
}

/** Exams and deadlines grouped by tag, like the Upcoming board in Notion. */
export function Board({ w, onOpen, courseId }) {
  const { data, today } = useApp();
  const [past, setPast] = useState(false);
  const list = w.occ(past ? addDays(today, -200) : today, past ? addDays(today, -1) : addDays(today, 200)).filter((o) => w.isTask(o) && (!courseId || o.course_id === courseId));
  if (past) list.reverse();
  const groups = data.tags.filter((g) => list.some((o) => o.tag_id === g.id));
  return (
    <>
      <div className="bar"><Seg label="Time" value={past} onChange={setPast} options={[[false, 'Coming up'], [true, 'Finished']]} /></div>
      {!list.length && <Empty>{past ? 'Nothing has finished yet.' : 'No exams or deadlines are set.'}</Empty>}
      <div className="board">
        {groups.map((g) => (
          <section key={g.id} className={'c-' + g.color}>
            <h2><Tag tag={g} /> <span className="muted">{list.filter((o) => o.tag_id === g.id).length}</span></h2>
            {list.filter((o) => o.tag_id === g.id).map((o) => {
              const n = diffDays(today, o.date);
              const res = w.results.get(o.key);
              return (
                <div key={o.key} className={cx('bcard', 'c-' + w.colour(o), o.cancelled && 'cancelled', res?.done && 'done')}><DoneBox o={o} w={w} /><button type="button" onClick={() => (onOpen ? onOpen(o) : go(`item/${o.item_id}/${o.orig_date}`))}>
                  <b><EventName o={o} w={w} /></b><span>{niceDate(o.date)}, <Times date={o.date} start={o.start} end={o.end} />{o.item.group_work && ', group'} <CrTag cr={w.crOf(o.item)} /></span>
                  <small>{o.cancelled ? 'Cancelled' : res?.done ? (res.marks ? `${res.marks}${res.out_of || o.item.marks ? ` out of ${res.out_of || o.item.marks}` : ''}` : g.kind === 'deadline' ? 'Submitted' : 'Finished') : n >= 0 ? relativeDay(o.date, today) : 'Marks not written'}</small>
                </button></div>
              );
            })}
          </section>
        ))}
      </div>
    </>
  );
}
