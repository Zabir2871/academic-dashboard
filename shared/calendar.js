// Google Calendar links and .ics files (Apple Calendar, Outlook, and the live feed).
import { addDays, toMin } from './schedule.js';

export function toUtc(date, time, tz) {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const offset = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms;
  };
  let ms = guess - offset(guess);
  ms = guess - offset(ms);
  return new Date(ms);
}
const stamp = (d) => d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
const plain = (d) => d.replace(/-/g, '');

function times(ev, tz) {
  if (!ev.start) return { allDay: true, a: plain(ev.date), b: plain(addDays(ev.date, 1)) };
  const end = ev.end && toMin(ev.end) > toMin(ev.start) ? ev.end : null;
  const a = toUtc(ev.date, ev.start, tz);
  const b = end ? toUtc(ev.date, end, tz) : new Date(a.getTime() + 3600000);
  return { a: stamp(a), b: stamp(b) };
}

export function googleUrl(ev, tz) {
  const t = times(ev, tz);
  const p = new URLSearchParams({ action: 'TEMPLATE', text: ev.title, dates: `${t.a}/${t.b}` });
  if (ev.details) p.set('details', ev.details);
  if (ev.room) p.set('location', ev.room);
  if (ev.weekly) p.set('recur', 'RRULE:FREQ=WEEKLY' + (ev.until ? `;UNTIL=${plain(ev.until)}T235959Z` : ''));
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
function fold(line) {
  const enc = new TextEncoder();
  let out = '';
  let len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > 73) { out += '\r\n '; len = 1; }
    out += ch;
    len += n;
  }
  return out;
}

/** events: [{uid,title,date,start,end,room,details,cancelled,alarms:[minutes]}] */
export function makeIcs(events, { name = 'Routine', tz = 'Asia/Dhaka', now = new Date() } = {}) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Khata//Routine//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`, `X-WR-TIMEZONE:${tz}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT2H', 'X-PUBLISHED-TTL:PT2H'];
  for (const ev of events) {
    const t = times(ev, tz);
    L.push('BEGIN:VEVENT', `UID:${ev.uid}@khata`, `DTSTAMP:${stamp(now)}`);
    if (t.allDay) L.push(`DTSTART;VALUE=DATE:${t.a}`, `DTEND;VALUE=DATE:${t.b}`);
    else L.push(`DTSTART:${t.a}`, `DTEND:${t.b}`);
    if (ev.weekly) L.push('RRULE:FREQ=WEEKLY' + (ev.until ? `;UNTIL=${plain(ev.until)}T235959Z` : ''));
    L.push(`SUMMARY:${esc(ev.title)}`);
    if (ev.room) L.push(`LOCATION:${esc(ev.room)}`);
    if (ev.details) L.push(`DESCRIPTION:${esc(ev.details)}`);
    if (ev.cancelled) L.push('STATUS:CANCELLED');
    for (const m of ev.alarms || []) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(ev.title)}`, `TRIGGER:-PT${m}M`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
