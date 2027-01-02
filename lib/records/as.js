// How a value is written, said by writing one: as 'Fri 2 Nov', as '$1,234.50',
// as '3 h ago', as '.500', as '2nd', as 'Yes | Not yet'. The sample is read for
// its shape, and what is in it that is no part of the value stays as it is.

const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n) => String(n).padStart(2, '0');
const DAY = 86400000;
const dayOf = (iso) => Math.floor(Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`) / DAY);
const secsOf = (iso) => { const m = String(iso).match(/T(\d\d):(\d\d)(?::(\d\d))?/); return dayOf(iso) * 86400 + (m ? +m[1] * 3600 + +m[2] * 60 + (+m[3] || 0) : 0); };
const ordinal = (n) => { const t = Math.abs(n) % 100, u = t % 10; return `${n}${t > 10 && t < 14 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'}`; };

// ------------------------------------------------------------ reading a sample
const TOKEN = new RegExp([
  '(?<iso>\\d{4}-\\d\\d-\\d\\d)', '(?<slash>\\d{1,2}[/.]\\d{1,2}(?:[/.](?:\\d{4}|\\d\\d))?(?!\\d))',
  '(?<clock>\\d{1,2}:\\d\\d(?::\\d\\d)?(?:\\s?[ap]m\\b)?|\\d{1,2}\\s?[ap]m\\b)', '(?<rel>\\btoday\\b)',
  `(?<wide>${DAYS.join('|')})`, `(?<wday>${DAYS.map((d) => d.slice(0, 3)).join('|')})\\b`,
  `(?<month>${LONG.filter((m) => m !== 'May').join('|')})`, `(?<mon>${LONG.map((m) => m.slice(0, 3)).join('|')})\\b`,
  '(?<year>\\d{4})', '(?<nth>\\d{1,2}(?:st|nd|rd|th))', '(?<day>\\d{1,2})',
].join('|'), 'gi');
const AGO = /^(in\s+)?\d+(\s*)(s|sec|m|min|minutes?|h|hours?|d|days?|w|weeks?)(\s+ago)?$/i;
const cache = new Map();
// The pieces of a sample for a day or a time: what each stands for, and the rest as it is.
function pieces(text) {
  if (cache.has(text)) return cache.get(text);
  const out = [];
  let from = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > from) out.push(['', text.slice(from, m.index)]);
    out.push([Object.keys(m.groups).find((k) => m.groups[k] !== undefined), m[0]]);
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push(['', text.slice(from)]);
  cache.set(text, out);
  return out;
}
// 'Today 14:05 or 2 Nov': the first while the day is near, the other after that.
const halves = (text) => { const m = text.match(/^([\s\S]*?)\s+or\s+([\s\S]+)$/); return m && (AGO.test(m[1].trim()) || /\btoday\b/i.test(m[1])) ? [m[1], m[2]] : [text, null]; };
export const near = (text) => AGO.test(halves(text)[0].trim()) || /\btoday\b/i.test(text);

function clock(sample, h, m, s) {
  const [, hh, mm, ss, gap, half] = sample.match(/^(\d{1,2})(?::(\d\d))?(?::(\d\d))?(\s?)([ap]m)?$/i);
  const hour = half ? (h % 12) || 12 : h, wide = half ? hh[0] === '0' : hh.length > 1;
  return `${wide ? two(hour) : hour}${mm || m ? `:${two(m)}` : ''}${ss ? `:${two(s)}` : ''}${half ? `${gap}${(h < 12 ? 'am' : 'pm')[half[0] === half[0].toUpperCase() ? 'toUpperCase' : 'toString']()}` : ''}`;
}
function slashed(sample, y, m, d) {
  const sep = sample.match(/[/.]/)[0], [a, b, c] = sample.split(/[/.]/), first = +a > 12 || (sep === '.' && +b <= 12), put = (x, n) => (x.length > 1 && (x[0] === '0' || +x > 9) ? two(n) : n);
  return [first ? put(a, d) : put(a, m), first ? put(b, m) : put(b, d), ...(c ? [c.length > 2 ? y : two(y % 100)] : [])].join(sep);
}
function dated(sample, raw, now) {
  const v = String(raw), has = /^\d{4}-\d\d/.test(v), [y, mo, d] = has ? v.slice(0, 10).split('-').map(Number) : [], t = v.match(/(?:^|T)(\d\d):(\d\d)(?::(\d\d))?/);
  const on = has && d ? dayOf(v) : null, off = on === null ? null : on - dayOf(now);
  const word = (s, w) => (s[0] === s[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w);
  const say = (text) => pieces(text).map(([k, s]) => {
    if (!k) return s;
    if (k === 'clock') return t ? clock(s, +t[1], +t[2], +t[3] || 0) : '';
    if (!has) return s;
    if (k === 'rel') return off === null ? '' : word(s, off === 0 ? 'today' : off === 1 ? 'tomorrow' : off === -1 ? 'yesterday' : say('2 Nov'));
    if (k === 'iso') return v.slice(0, 10);
    if (k === 'slash') return slashed(s, y, mo, d);
    if (k === 'year') return String(y);
    if (k === 'month') return LONG[mo - 1];
    if (k === 'mon') return LONG[mo - 1].slice(0, 3);
    if (k === 'wide' || k === 'wday') { const w = DAYS[((on % 7) + 11) % 7]; return k === 'wide' ? w : w.slice(0, 3); }
    if (k === 'nth') return ordinal(d);
    return s.length > 1 && s[0] === '0' ? two(d) : String(d);
  }).join('').replace(/\s{2,}/g, ' ').trim();
  const [first, later] = halves(sample), ago = first.trim().match(AGO);
  if (ago && has) {
    const whole = !v.includes('T'), gone = whole ? -off * 86400 : secsOf(now) - secsOf(v), n = Math.abs(gone), days = Math.round(n / 86400), worded = ago[1] || ago[4], full = ago[3].length > 3 || /^(?:days?)$/i.test(ago[3]);
    if (later && n > 7 * 86400) return say(later);
    if (whole && !gone) return worded ? 'today' : 'now';
    if (n < 45) return worded ? 'just now' : 'now';
    if (n > 56 * 86400) return say('2 Nov 2026');
    const [x, u] = n < 3570 ? [Math.round(n / 60) || 1, 'minute'] : n < 86400 ? [Math.round(n / 3600), 'hour'] : days < 14 ? [days, 'day'] : [Math.round(days / 7), 'week'];
    const unit = full ? ` ${u}${x === 1 ? '' : 's'}` : `${ago[2]}${ago[3].length > 1 ? { minute: 'min', hour: 'h', day: 'd', week: 'w' }[u] : u[0]}`;
    return !worded ? `${x}${unit}` : gone < 0 ? `in ${x}${unit}` : `${x}${unit} ago`;
  }
  if (later && off !== null && Math.abs(off) > 1) return say(later);
  return say(first);
}

// ------------------------------------------------------------ numbers
const NUMBER = /([-+]?)((?:\d[\d,]*)?(?:\.\d+)?)(\s?[KMB]\b|(?:st|nd|rd|th)\b)?/;
function numbered(sample, n) {
  // ●●○ is so many of each: three in all, and as many filled as the number says.
  const marks = sample.match(/^([^\w\s])\1*([^\w\s])\2*$/u);
  if (marks && !/[\d.]/.test(sample)) { const all = [...sample].length, on = Math.max(0, Math.min(all, Math.round(n))); return marks[1].repeat(on) + marks[2].repeat(all - on); }
  const at = sample.search(/[-+]?(?:\d|\.\d)/);
  if (at < 0) return null;
  // A sign stands before the currency too: '+$1,234'.
  const [hit, near, digits, tail = ''] = sample.slice(at).match(NUMBER), lead = sample.slice(0, at).match(/^([-+]?)([\s\S]*)$/), sign = near || lead[1], before = lead[2], after = sample.slice(at + hit.length);
  const [whole, part = ''] = digits.split('.'), plain = whole.replace(/,/g, ''), places = part.length;
  const size = Math.abs(n), rounded = +size.toFixed(places), minus = n < 0 && rounded !== 0 ? '-' : sign === '+' && rounded !== 0 ? '+' : '';
  let text;
  if (/[KMB]/.test(tail)) text = new Intl.NumberFormat('en-US', { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: places }).format(size);
  else if (/[a-z]/.test(tail)) text = ordinal(Math.round(size));
  else {
    text = new Intl.NumberFormat('en-US', { useGrouping: whole.includes(',') || plain.length < 4, minimumFractionDigits: places, maximumFractionDigits: places, minimumIntegerDigits: plain.length > 1 && plain[0] === '0' ? plain.length : 1 }).format(size);
    if (!whole) text = text.replace(/^0(?=\.)/, '');
  }
  return `${minus}${before}${text}${after}`;
}
function lasted(sample, secs) {
  // '+0:42', '+0.35': ahead or behind, always with its sign.
  if (/^\s*\+/.test(sample)) { const text = lasted(sample.replace('+', ''), Math.abs(secs)); return text === null ? null : `${secs < 0 ? '-' : secs > 0 ? '+' : ''}${text}`; }
  // '0.35', '07': the seconds as a plain number, with as many places.
  const bare = sample.trim().match(/^(\d+)(?:\.(\d+))?$/);
  if (bare) { const t = secs.toFixed((bare[2] || '').length); return /^0\d/.test(bare[1]) ? t.padStart(sample.trim().length, '0') : t; }
  const s = sample.trim(), one = s.match(/^(\d+(?:\.(\d+))?)(\s*)(s|sec|min|m|h|hours?|minutes?|days?)$/i);
  if (one) { const u = one[4][0].toLowerCase(), n = secs / (u === 's' ? 1 : u === 'h' ? 3600 : u === 'd' ? 86400 : 60), t = n.toFixed((one[2] || '').length); return `${t}${one[3]}${/^(?:hour|minute|day)/i.test(one[4]) ? `${one[4].replace(/s$/, '')}${+t === 1 ? '' : 's'}` : one[4]}`; }
  const c = s.match(/^(\d+)(?::(\d\d))?:(\d\d)(?:\.(\d+))?$/);
  if (c) { const p = (c[4] || '').length, t = +Math.abs(secs).toFixed(p), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60, end = p ? x.toFixed(p).padStart(p + 3, '0') : two(Math.floor(x)); return `${secs < 0 ? '-' : ''}${c[2] !== undefined || h ? `${c[2] !== undefined && c[1].length > 1 ? two(h) : h}:${two(m)}` : c[1].length > 1 ? two(m) : m}:${end}`; }
  const w = s.match(/^\d+(\s*)(h|hr|hours?)(\s*)\d+(\s*)(m|min|minutes?)$/i);
  if (w) { const t = Math.round(Math.abs(secs) / 60), h = Math.floor(t / 60), m = t % 60; return `${secs < 0 ? '-' : ''}${[h ? `${h}${w[1]}${w[2]}` : '', m || !h ? `${m}${w[4]}${w[5]}` : ''].filter(Boolean).join(w[3])}`; }
  return null;
}

// What a value of this type reads as, or null where the sample is not for it.
const CLOCK = /^\s*\+?\d+(?::\d\d){1,2}(?:\.\d+)?\s*$/;
const COUNTED = new Set(['number', 'money', 'range', 'rating', 'percent']);
export function sayAs(type, sample, raw, now, seconds = null) {
  if (type === 'toggle') { const [yes, no = ''] = sample.split('|').map((x) => x.trim()); return raw === null || raw === undefined || raw === false ? no : yes; }
  if (raw === null || raw === undefined || raw === '') return '';
  if (type === 'date' || type === 'datetime' || type === 'time' || type === 'month') return dated(sample, type === 'month' ? `${String(raw).slice(0, 7)}-01` : raw, now);
  if (type === 'duration') return seconds === null ? null : lasted(sample, seconds);
  // A number shown as '0:42' is so many seconds.
  if (COUNTED.has(type)) return isNaN(+raw) ? null : CLOCK.test(sample) ? lasted(sample, +raw) : numbered(sample, +raw);
  return null;
}
// What is wrong with a sample, for a value of this type; null when nothing is.
export function badSample(type, sample) {
  if (type === 'toggle') return sample.includes('|') ? null : `says what yes and no read as: 'Open | Closed'`;
  if (type === 'date' || type === 'datetime' || type === 'month' || type === 'time') {
    const s = pieces(sample).find(([k]) => k === 'slash');
    if (s && s[1].includes('/')) { const [a, b] = s[1].split('/'); if (+a <= 12 && +b <= 12) return `may be a day and a month either way round: write a day over 12 ('31/12/2026' or '12/31/2026')`; }
    return pieces(sample).some(([k]) => k) || near(sample) ? null : `is no day or time: write one as it should look ('Fri 2 Nov', '14:05', '3 h ago')`;
  }
  if (type === 'duration') return lasted(sample, 60) === null ? `is no length of time: write one as it should look ('1 h 5 min', '0:42', '90 min')` : null;
  if (COUNTED.has(type)) return numbered(sample, 1) === null ? `holds no number: write one as it should look ('1,234.50', '$12', '45%', '2nd', '●●○')` : null;
  return 'is for numbers, days, times and yes/no';
}
