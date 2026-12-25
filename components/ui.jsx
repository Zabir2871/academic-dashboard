'use client';
import { cloneElement, isValidElement, useLayoutEffect, useEffect, useId, useRef, useState } from 'react';
import { Bold, Check, CircleHelp, ExternalLink, Heading2, List, ListTodo, Minus, Plus, X } from 'lucide-react';
import { useApp } from './store.jsx';
import { DAYS_SHORT, clock } from '../shared/schedule.js';
import { COLORS } from '../shared/colors.js';
import { WEIGHTS } from '../shared/planner.js';

export { COLORS };
export const cx = (...a) => a.filter(Boolean).join(' ');

export function Btn({ kind = '', icon: Icon, tip, busy, children, className, ...p }) {
  return (
    <button type="button" className={cx('btn', kind, !children && 'icon', className)} data-tip={tip} aria-label={!children ? tip : undefined} {...p} disabled={busy || p.disabled}>
      {Icon && <Icon size={17} strokeWidth={2} aria-hidden />}{children}
    </button>
  );
}
/** A button that waits for its own work, so nothing is sent twice. */
export function DoBtn({ run, ...p }) {
  const [busy, set] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return <Btn {...p} busy={busy} onClick={async () => { set(true); try { await run(); } finally { if (alive.current) set(false); } }} />;
}

export function Tag({ tag, children }) {
  return <span className={cx('tag', 'c-' + (tag?.color || 'grey'))}>{children || tag?.name || 'No tag'}</span>;
}
export const Help = ({ text }) => (text ? <button type="button" className="help" data-tip={text} data-help="" aria-label={text}><CircleHelp size={14} aria-hidden /></button> : null);

/** One tooltip for the whole app: hover, keyboard focus, or a tap on a "?" */
export function Tooltips() {
  const ref = useRef(null);
  const [tip, setTip] = useState(null);
  useEffect(() => {
    let timer;
    const show = (el) => { const r = el.getBoundingClientRect(); setTip({ text: el.dataset.tip, x: r.left + r.width / 2, top: r.top, bottom: r.bottom, el }); };
    const hide = () => { clearTimeout(timer); setTip(null); };
    const over = (e) => { if (e.pointerType !== 'mouse') return; const el = e.target.closest?.('[data-tip]'); clearTimeout(timer); if (el?.dataset.tip) timer = setTimeout(() => show(el), 350); else setTip(null); };
    const click = (e) => { const el = e.target.closest?.('[data-help]'); if (el) { e.preventDefault(); clearTimeout(timer); setTip((t) => { if (t?.el === el) return null; const r = el.getBoundingClientRect(); return { text: el.dataset.tip, x: r.left + r.width / 2, top: r.top, bottom: r.bottom, el }; }); } else hide(); };
    const focus = (e) => { const el = e.target.closest?.('[data-tip]'); if (el?.matches(':focus-visible') && !el.dataset.help) show(el); };
    const key = (e) => { if (e.key === 'Escape') hide(); };
    document.addEventListener('pointerover', over); document.addEventListener('click', click, true); document.addEventListener('focusin', focus); document.addEventListener('scroll', hide, true); document.addEventListener('keydown', key);
    return () => { clearTimeout(timer); document.removeEventListener('pointerover', over); document.removeEventListener('click', click, true); document.removeEventListener('focusin', focus); document.removeEventListener('scroll', hide, true); document.removeEventListener('keydown', key); };
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!tip) { if (el.matches(':popover-open')) el.hidePopover(); return; }
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, tip.x - w / 2)) + 'px';
    el.style.top = (tip.top - h - 8 > 8 ? tip.top - h - 8 : tip.bottom + 8) + 'px';
  }, [tip]);
  return <div ref={ref} popover="manual" className="tooltip" role="tooltip">{tip?.text}</div>;
}

export function Toast() {
  const { toast, setToast } = useApp();
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!toast) { if (el?.matches(':popover-open')) el.hidePopover(); return; }
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
    const t = setTimeout(() => setToast(null), toast.bad ? 6500 : 3200);
    return () => clearTimeout(t);
  }, [toast, setToast]);
  return (
    <div ref={ref} popover="manual" className={cx('toast', toast?.bad && 'bad')} role="status">
      {toast && <><span>{toast.text}</span><button type="button" onClick={() => setToast(null)} aria-label="Close message"><X size={16} /></button></>}
    </div>
  );
}

export function Dialog({ title, onClose, children, foot, wide, head, className }) {
  const ref = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => { const d = ref.current; if (!d.open) d.showModal(); return () => { if (d.open) d.close(); }; }, []);
  return (
    <dialog ref={ref} className={cx('dialog', wide && 'wide', className)} aria-label={title} onCancel={(e) => { e.preventDefault(); close.current(); }} onPointerDown={(e) => { if (e.target === ref.current) ref.current.dataset.down = '1'; else delete ref.current.dataset.down; }} onClick={(e) => { if (e.target === ref.current && ref.current.dataset.down) close.current(); }}>
      <div className="dialog-in">
        <header><h2>{title}</h2>{head}<Btn icon={X} tip="Close" onClick={() => close.current()} /></header>
        <div className="dialog-body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </dialog>
  );
}
export function Confirm({ title, body, yes, danger = true, onYes, onClose, children }) {
  return <Dialog title={title} onClose={onClose} foot={<><Btn onClick={onClose}>Cancel</Btn><DoBtn kind={danger ? 'danger' : 'primary'} run={async () => { await onYes(); onClose(); }}>{yes}</DoBtn></>}>{body && <p>{body}</p>}{children}</Dialog>;
}

/** Label + tooltip + example line, all taken from the editable texts under key `k`. */
export function Field({ k, label, tip, need, wide, children, group, roomy }) {
  const { t } = useApp();
  const id = useId();
  const hint = k ? t(k + '.hint') : undefined;
  const text = label ?? t(k + '.label');
  const child = isValidElement(children) && !group ? cloneElement(children, { id, placeholder: children.props.placeholder ?? hint, hint, required: undefined, 'aria-required': need || undefined }) : children;
  return (
    <div className={cx('field', wide && 'wide', roomy && 'roomy')} role={group ? 'group' : undefined} aria-label={group ? text : undefined}>
      <div className="field-top">{group ? <span className="lab">{text}</span> : <label className="lab" htmlFor={id}>{text}</label>}{need && <span className="need" title="Needed">needed</span>}<Help text={tip ?? (k ? t(k + '.tip') : '')} /></div>
      {child}
    </div>
  );
}
export const Input = ({ value, onChange, hint, ...p }) => <input className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...p} />;
export const Area = ({ value, onChange, hint, rows = 3, ...p }) => <textarea className="input" rows={rows} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...p} />;
export function Select({ value, onChange, options, empty, hint, placeholder, ...p }) {
  const none = empty === true ? placeholder || hint || 'None' : empty;
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : options.find((o) => String(o[0]) === e.target.value)?.[0] ?? e.target.value)} {...p}>
      {none !== undefined && none !== false && <option value="">{none}</option>}
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
export function Check2({ checked, onChange, children, tip, ...p }) {
  return <label className="check" data-tip={tip}><input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} {...p} /><span className="box" aria-hidden><Check size={13} strokeWidth={3} /></span>{children && <span>{children}</span>}</label>;
}
export function Switch({ checked, onChange, children, tip }) {
  return <label className="switch"><input type="checkbox" role="switch" checked={!!checked} onChange={(e) => onChange(e.target.checked)} /><span className="track" aria-hidden />{children && <span className="switch-text">{children}</span>}<Help text={tip} /></label>;
}
export function Seg({ value, onChange, options, label }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, l, tip]) => <button type="button" key={v} aria-pressed={v === value} data-tip={tip} onClick={() => onChange(v)}>{l}</button>)}</div>;
}
export function DayPick({ value = [], onChange, single, start = 0 }) {
  const order = Array.from({ length: 7 }, (_, i) => (i + start) % 7);
  return <div className="daypick">{order.map((d) => <button type="button" key={d} aria-pressed={value.includes(d)} onClick={() => onChange(single ? [d] : value.includes(d) ? value.filter((x) => x !== d) : [...value, d].sort())}>{DAYS_SHORT[d]}</button>)}</div>;
}
export function ColorPick({ value, onChange, ...p }) {
  return <div className="colorpick" id={p.id}>{COLORS.map((c) => <button type="button" key={c} className={'c-' + c} aria-pressed={c === value} aria-label={c} data-tip={c[0].toUpperCase() + c.slice(1)} onClick={() => onChange(c)}>{c === value && <Check size={15} strokeWidth={3} />}</button>)}</div>;
}
export function Tabs({ value, onChange, options, label }) {
  const ref = useRef(null);
  useEffect(() => { const el = ref.current?.querySelector('[aria-selected=true]'); if (el) ref.current.scrollLeft = Math.max(0, el.offsetLeft - ref.current.offsetLeft - 40); }, [value]);
  return <div className="tabs" role="tablist" aria-label={label} ref={ref}>{options.map(([v, l, n]) => <button type="button" role="tab" key={v} aria-selected={v === value} onClick={() => onChange(v)}>{l}{n ? <b>{n}</b> : null}</button>)}</div>;
}
export const Empty = ({ children, action }) => <div className="empty"><p>{children}</p>{action}</div>;
export function Page({ title, tip, actions, children, back }) {
  return <div className="page"><header className="page-head">{back}<h1>{title}</h1><Help text={tip} /><div className="page-actions">{actions}</div></header>{children}</div>;
}
export const Section = ({ title, tip, actions, children, className }) => <section className={cx('section', className)}><header className="section-head"><h2>{title}</h2><Help text={tip} /><div className="page-actions">{actions}</div></header>{children}</section>;

// ---- custom fields the SuperUser added to a form ----
export function CustomFields({ form, tagId, value, onChange }) {
  const { data } = useApp();
  const list = data.fields.filter((f) => f.form === form && (!f.tag_ids.length || f.tag_ids.includes(tagId)));
  return list.map((f) => {
    const v = value?.[f.id];
    const set = (x) => onChange({ ...value, [f.id]: x });
    if (f.type === 'checkbox') return <div className="field" key={f.id}><Check2 checked={v} onChange={set}>{f.label}</Check2><Help text={f.tooltip} /></div>;
    return (
      <Field key={f.id} label={f.label} tip={f.tooltip} need={f.required} wide={f.type === 'long'}>
        {f.type === 'long' ? <Area value={v} onChange={set} placeholder={f.placeholder} /> : f.type === 'choice' ? <Select value={v} onChange={set} options={f.options.map((o) => [o, o])} empty={f.placeholder || 'Choose one'} />
          : <Input value={v} onChange={set} placeholder={f.placeholder} type={{ number: 'number', date: 'date', time: 'time', link: 'url' }[f.type] || 'text'} />}
      </Field>
    );
  });
}
export function CustomValues({ form, value }) {
  const { data } = useApp();
  const rows = data.fields.filter((f) => f.form === form && value?.[f.id] !== undefined && value[f.id] !== '' && value[f.id] !== false);
  return rows.map((f) => <Prop key={f.id} label={f.label}>{f.type === 'link' ? <Ext href={value[f.id]} /> : f.type === 'checkbox' ? 'Yes' : value[f.id]}</Prop>);
}
export const Prop = ({ label, children }) => (children ? <div className="prop"><dt>{label}</dt><dd>{children}</dd></div> : null);
export const Ext = ({ href, children }) => (/^https?:\/\//i.test(href || '') ? <a href={href} target="_blank" rel="noopener noreferrer">{children || new URL(href).hostname.replace(/^www\./, '')}</a> : null);

// ---- notes: a small, safe subset of Markdown ----
function inline(s, key) {
  const out = [];
  const re = /(\*\*(.+?)\*\*)|(`([^`]+)`)|(https?:\/\/[^\s<>()]+)|(\*(\S.*?)\*)/g;
  let i = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > i) out.push(s.slice(i, m.index));
    if (m[2]) out.push(<strong key={key + m.index}>{m[2]}</strong>);
    else if (m[4]) out.push(<code key={key + m.index}>{m[4]}</code>);
    else if (m[5]) out.push(<a key={key + m.index} href={m[5]} target="_blank" rel="noopener noreferrer">{m[5]}</a>);
    else out.push(<em key={key + m.index}>{m[7]}</em>);
    i = m.index + m[0].length;
  }
  if (i < s.length) out.push(s.slice(i));
  return out;
}
export function Markdown({ text, onToggle }) {
  const lines = (text || '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if ((m = l.match(/^(#{1,3})\s+(.*)/))) { const H = 'h' + (m[1].length + 2); out.push(<H key={i}>{inline(m[2], i)}</H>); }
    else if ((m = l.match(/^\s*[-*]\s+\[( |x|X)\]\s*(.*)/))) { const n = i; const on = m[1] !== ' '; out.push(<div key={i} className={cx('md-check', on && 'on')}><Check2 checked={on} disabled={!onToggle} onChange={() => onToggle?.(n)}>{inline(m[2], i)}</Check2></div>); }
    else if ((m = l.match(/^\s*[-*]\s+(.*)/))) { const ls = []; for (; i < lines.length && (m = lines[i].match(/^\s*[-*]\s+(?!\[[ xX]\])(.*)/)); i++) ls.push(<li key={i}>{inline(m[1], i)}</li>); i--; out.push(<ul key={i}>{ls}</ul>); }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { const ls = []; for (; i < lines.length && (m = lines[i].match(/^\s*\d+[.)]\s+(.*)/)); i++) ls.push(<li key={i}>{inline(m[1], i)}</li>); i--; out.push(<ol key={i}>{ls}</ol>); }
    else if ((m = l.match(/^>\s?(.*)/))) out.push(<blockquote key={i}>{inline(m[1], i)}</blockquote>);
    else if (l.trim()) out.push(<p key={i}>{inline(l, i)}</p>);
  }
  return <div className="md">{out}</div>;
}
/** Shows the note; tap to write. Saves by itself a moment after you stop typing. */
export function NoteEditor({ value, onSave, placeholder, tall, startOpen }) {
  const [text, setText] = useState(value || '');
  const [open, setOpen] = useState(!!startOpen || !value);
  const [state, setState] = useState('');
  const area = useRef(null);
  const timer = useRef(null);
  const saved = useRef(value || '');
  const latest = useRef(text);
  const save = useRef(onSave);
  latest.current = text;
  save.current = onSave;
  const flush = async () => {
    clearTimeout(timer.current);
    if (latest.current === saved.current) return;
    const v = latest.current;
    saved.current = v;
    setState('Saving');
    const ok = await save.current(v);
    if (ok === null) { saved.current = null; setState('Not saved. Your text is still here.'); } else setState('Saved');
  };
  useEffect(() => { if (value !== undefined && saved.current !== null && latest.current === saved.current && value !== saved.current) { saved.current = value || ''; setText(value || ''); } }, [value]);
  useEffect(() => () => { clearTimeout(timer.current); if (latest.current !== saved.current) save.current(latest.current); }, []);
  const change = (v) => { setText(v); latest.current = v; setState(''); clearTimeout(timer.current); timer.current = setTimeout(flush, 1200); };
  const wrap = (kind) => {
    const el = area.current;
    const a = el.selectionStart, b = el.selectionEnd;
    let v, c;
    if (kind === 'bold') { v = text.slice(0, a) + '**' + (text.slice(a, b) || 'bold') + '**' + text.slice(b); c = b + 4; }
    else { const s = text.lastIndexOf('\n', a - 1) + 1; const pre = { h: '## ', li: '- ', todo: '- [ ] ' }[kind]; v = text.slice(0, s) + pre + text.slice(s); c = b + pre.length; }
    change(v);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(c, c); });
  };
  const toggle = (n) => { const l = text.split('\n'); l[n] = /\[ \]/.test(l[n]) ? l[n].replace('[ ]', '[x]') : l[n].replace(/\[[xX]\]/, '[ ]'); change(l.join('\n')); };
  if (!open && text) return <div className="note-view" role="button" tabIndex={0} aria-label="Edit note" onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) setOpen(true); }} onClick={(e) => { if (!e.target.closest('a,label')) setOpen(true); }}><Markdown text={text} onToggle={toggle} /></div>;
  return (
    <div className={cx('note-edit', tall && 'tall')}>
      <div className="note-bar"><Btn icon={Bold} tip="Bold" onClick={() => wrap('bold')} /><Btn icon={Heading2} tip="Heading" onClick={() => wrap('h')} /><Btn icon={List} tip="List" onClick={() => wrap('li')} /><Btn icon={ListTodo} tip="Checklist" onClick={() => wrap('todo')} /><span className="note-state">{state}</span>{text && <Btn onClick={() => { flush(); setOpen(false); }}>Done</Btn>}</div>
      <textarea ref={area} value={text} placeholder={placeholder} aria-label={placeholder} onChange={(e) => change(e.target.value)} onBlur={flush} rows={tall ? 18 : 6} autoFocus={open && !startOpen && !!value} />
    </div>
  );
}
/** A course on its own colour. Used wherever a course is mentioned. */
export function Course({ c, long }) {
  if (!c) return null;
  return <span className={cx('coursechip', 'c-' + c.color)}>{long ? c.title : c.short || c.code || c.title}</span>;
}
export const EventName = ({ o, w, long }) => { const { c, text } = w.parts(o, long); return <>{c && <Course c={c} />}{c && text ? ' ' : ''}{text}</>; };

/** Shows which CR gave an entry, in semesters with more than one CR. */
export const CrTag = ({ cr }) => (cr ? <span className={cx('crtag', 'c-' + cr.color)} data-tip={`Added by ${cr.nickname}`}>{cr.label || cr.nickname}</span> : null);
/** Five steps from very little to most. */
export function Weight({ value = 3, onChange, label, small }) {
  const word = WEIGHTS.find((x) => x[0] === value)?.[1];
  return <span className={cx('weight', small && 'small')} role="group" aria-label={`Weight of ${label}: ${word}`}><span className="wbars">{WEIGHTS.map(([n, l]) => <button type="button" key={n} aria-pressed={value === n} className={n <= value ? 'on' : ''} aria-label={l} data-tip={l} onClick={() => onChange(n)} />)}</span><small>{word}</small></span>;
}
export const LinkRows = ({ value, onChange, hint }) => {
  const set = (i, p) => onChange(value.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return <div className="linkrows">{value.map((l, i) => <div key={i}><input className="input" type="url" value={l.url} placeholder={hint} aria-label="Link" onChange={(e) => set(i, { url: e.target.value })} /><input className="input" value={l.label} placeholder="Name of the link" aria-label="Name of the link" onChange={(e) => set(i, { label: e.target.value })} /><Btn icon={X} tip="Remove link" onClick={() => onChange(value.filter((_, j) => j !== i))} /></div>)}<Btn icon={Plus} onClick={() => onChange([...value, { label: '', url: '' }])}>Add a link</Btn></div>;
};
export const LinkButtons = ({ links }) => (links?.length ? <div className="row-actions">{links.filter((l) => /^https?:/.test(l.url)).map((l, i) => <a key={i} className="btn" href={l.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden />{l.label || new URL(l.url).hostname.replace(/^www\./, '')}</a>)}</div> : null);

/** The start time is bold. Once it has begun, the end time is bold instead. */
export function Times({ date, start, end, stack }) {
  const { today, time, h24 } = useApp();
  if (!start) return <span className="times"><b>Any time</b></span>;
  const on = date === today && !!end && start <= time && time < end;
  const A = on ? 'span' : 'b';
  const B = on ? 'b' : 'span';
  return <span className={cx('times', stack && 'stack', on && 'on')}><A>{clock(start, h24)}</A>{end && <>{!stack && ' to '}<B>{clock(end, h24)}</B></>}</span>;
}

/** Ticks off a class, assignment or exam. */
export function DoneBox({ o, w }) {
  const { act, today } = useApp();
  if (!w.src.results || o.cancelled) return null;
  const kind = o.tag?.kind;
  if (kind !== 'exam' && kind !== 'deadline' && o.date > today) return null;
  const word = kind === 'class' ? 'Attended' : kind === 'deadline' ? 'Submitted' : kind === 'exam' ? 'Finished' : 'Done';
  const res = w.results.get(o.key);
  const row = { item_id: o.item_id, date: o.orig_date, marks: res?.marks || '', out_of: res?.out_of || '' };
  return <Check2 checked={res?.done} tip={res?.done ? word : `Mark as ${word.toLowerCase()}`} aria-label={`${word}: ${w.name(o)}`} onChange={(done) => act('result.save', { ...row, done }, { now: (d) => ({ ...d, results: [...d.results.filter((r) => !(r.item_id === o.item_id && r.date === o.orig_date)), { ...row, done }] }) })} />;
}

/** A number with minus and plus, easy to hit with a thumb. */
export function Num({ value, onChange, min = 1, max = 600, step = 1, label, unit }) {
  const n = Number(value) || 0;
  const to = (x) => onChange(Math.min(max, Math.max(min, x)));
  return (
    <span className="stepnum" role="group" aria-label={label}>
      <button type="button" aria-label={`Less: ${label}`} disabled={n <= min} onClick={() => to(step > 1 ? Math.ceil(n / step) * step - step : n - 1)}><Minus size={15} aria-hidden /></button>
      <input type="number" inputMode="numeric" value={value} min={min} max={max} aria-label={label} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} onBlur={() => to(n)} />{unit && <span>{unit}</span>}
      <button type="button" aria-label={`More: ${label}`} disabled={n >= max} onClick={() => to(step > 1 ? Math.floor(n / step) * step + step : n + 1)}><Plus size={15} aria-hidden /></button>
    </span>
  );
}

/** The same, but it hands the number on only after a short pause, for values that are saved right away. */
export function LazyNum({ value, onChange, ...p }) {
  const [v, set] = useState(value);
  const timer = useRef(null);
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { last.current = value; set(value); } }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return <Num {...p} value={v} onChange={(x) => { set(x); clearTimeout(timer.current); if (x === '') return; timer.current = setTimeout(() => { if (x !== last.current) { last.current = x; onChange(x); } }, 600); }} />;
}

/** Shows as many children as there is room for. The rest are behind "See more", which opens them all. */
export function Fit({ items, render, title, empty, full }) {
  const box = useRef(null);
  const [n, setN] = useState(items.length);
  const [y, setY] = useState(0); // where the last visible row ends
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => {
      const kids = [...el.firstChild.children];
      const H = el.clientHeight;
      const bottom = (k) => k.offsetTop + k.offsetHeight;
      if (!kids.length || bottom(kids.at(-1)) <= H + 1) setN(kids.length);
      else { let c = 0; while (c < kids.length && bottom(kids[c]) <= H - 24) c++; setN(c); setY(c ? bottom(kids[c - 1]) : 0); }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(el.firstChild);
    return () => ro.disconnect();
  }, [items]);
  const rest = items.length - n;
  return (
    <div className="fit" ref={box}>
      <div className="fit-list">{items.map((x, i) => <div key={x.key ?? x.id ?? i} style={i >= n ? { visibility: 'hidden' } : undefined} inert={i >= n || undefined}>{render(x)}</div>)}</div>
      {!items.length && empty}
      {rest > 0 && <button type="button" className="seemore" style={{ top: y }} onClick={() => setOpen(true)}>{n ? `See ${rest} more` : `See all ${rest}`}</button>}
      {open && <Dialog wide title={title} onClose={() => setOpen(false)}>{full ? full(() => setOpen(false)) : <div className="list" onClick={(e) => { if (e.target.closest('a')) setOpen(false); }}>{items.map((x, i) => <div key={x.key ?? x.id ?? i}>{render(x)}</div>)}</div>}</Dialog>}
    </div>
  );
}

export function useAsk() {
  const [ask, set] = useState(null);
  return [ask ? <Confirm {...ask} onClose={() => set(null)} /> : null, set];
}
