// L091-time-layout: Go's time.Parse for an arbitrary layout, in UTC, as exact Unix
// nanoseconds. Fields the layout never names keep Go's defaults (year 0, January 1,
// midnight); a weekday is read and ignored, mismatch and all; a zone abbreviation is
// read at offset zero (the location is UTC, so an unknown name is a zone of its own
// at +00:00), while a numeric zone sets the offset. Range checks Go makes as a field
// is read (month, hour, minute, second, zone offset) fire on the spot; the day and
// day-of-year checks wait until the whole value, extra text included, is consumed.
// Errors are Go's ParseError texts: `parsing time <q> as <q>: cannot parse <q> as <q>`,
// `parsing time <q>: <field> out of range`, `parsing time <q>: extra text: <q>`, with
// <q> Go's quoting (printable ASCII kept, '"' and '\' escaped, other bytes \xhh).

import { DAYS_LONG, DAYS_SHORT, MONTHS_LONG, MONTHS_SHORT, scanLayout } from './chunks.js';

const MIN_NS = -9223372036854775808n;
const MAX_NS = 9223372036854775807n;
const isDigit = (ch) => ch >= '0' && ch <= '9';
const isUpper = (ch) => ch >= 'A' && ch <= 'Z';
const isLeap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysInMonth = (y, m) => (m === 2 && isLeap(y) ? 29 : MONTH_DAYS[m - 1]);

// Days from 1970-01-01 to year-month-day, proleptic Gregorian era arithmetic.
function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month > 2 ? month - 3 : month + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
}

// Go's quoting for a parse error (see the header).
function quote(text) {
  let out = '"';
  for (const ch of text) {
    const cp = ch.codePointAt(0) >= 0xd800 && ch.codePointAt(0) <= 0xdfff ? 0xfffd : ch.codePointAt(0);
    if (cp >= 0x20 && cp <= 0x7f && ch !== '"' && ch !== '\\') out += ch;
    else if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else {
      const bytes = cp < 0x80 ? [cp]
        : cp < 0x800 ? [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)]
          : cp < 0x10000 ? [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)]
            : [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
      for (const b of bytes) out += `\\x${b.toString(16).padStart(2, '0')}`;
    }
  }
  return `${out}"`;
}

// A parse in progress: the value, the cursor, the fields read so far, and Go's
// three error shapes bound to the whole value and layout.
function makeState(layout, value, fail) {
  const s = {
    value, i: 0, year: 0, month: 1, day: 1, hour: 0, minute: 0, second: 0, nanos: 0,
    am: false, pm: false, offset: 0, yday: null, monthSet: false, daySet: false,
  };
  s.cannot = (at, element) => fail(
    `parsing time ${quote(value)} as ${quote(layout)}: cannot parse ${quote(value.slice(at))} as ${quote(element)}`,
  );
  s.range = (field) => fail(`parsing time ${quote(value)}: ${field} out of range`);
  s.fixed = (count, element) => {
    for (let k = 0; k < count; k += 1) if (!isDigit(value[s.i + k])) throw s.cannot(s.i, element);
    const n = Number(value.slice(s.i, s.i + count));
    s.i += count;
    return n;
  };
  s.variable = (element, maxDigits = 2) => {
    if (!isDigit(value[s.i])) throw s.cannot(s.i, element);
    let n = 0;
    for (let k = 0; k < maxDigits && isDigit(value[s.i]); k += 1) {
      n = n * 10 + Number(value[s.i]);
      s.i += 1;
    }
    return n;
  };
  return s;
}

// A literal chunk: exact text, except a layout space matches one or more value
// spaces. A final all-space literal is optional when the value has run out.
function parseLiteral(s, chunk, isLast) {
  const { value } = s;
  if (isLast && /^ +$/.test(chunk.text)) {
    if (s.i < value.length && value[s.i] !== ' ') throw s.cannot(s.i, chunk.text);
    while (value[s.i] === ' ') s.i += 1;
    return;
  }
  for (const ch of chunk.text) {
    if (ch === ' ') {
      if (value[s.i] !== ' ') throw s.cannot(s.i, chunk.text);
      while (value[s.i] === ' ') s.i += 1;
    } else if (value[s.i] !== ch) throw s.cannot(s.i, chunk.text);
    else s.i += 1;
  }
}

// A month or weekday name, short (three letters) or long, case-insensitively.
function parseName(s, chunk, names) {
  const rest = s.value.slice(s.i).toLowerCase();
  const hit = names.findIndex((n) => rest.startsWith(n.toLowerCase()));
  if (hit < 0) throw s.cannot(s.i, chunk.text);
  s.i += names[hit].length;
  return hit;
}

// Fractional digits after a "." or "," at the cursor: the nanoseconds they name,
// or null when no separator-and-digit stands there. `exact` demands that many
// digits, leaving any further digits for what follows.
function parseFraction(s, exact) {
  const { value } = s;
  if ((value[s.i] !== '.' && value[s.i] !== ',') || !isDigit(value[s.i + 1])) return null;
  let j = s.i + 1;
  while (isDigit(value[j])) j += 1;
  if (exact !== null && j - s.i - 1 < exact) return null;
  const take = exact === null ? j - s.i - 1 : exact;
  const digits = value.slice(s.i + 1, s.i + 1 + take);
  s.i += 1 + take;
  return Number(digits.slice(0, 9).padEnd(9, '0'));
}

function parseFracChunk(s, chunk) {
  if (chunk.std === 'frac0') {
    const nanos = parseFraction(s, chunk.width);
    if (nanos === null) throw s.cannot(s.i, chunk.text);
    s.nanos = nanos;
  } else {
    const nanos = parseFraction(s, null);
    if (nanos !== null) s.nanos = nanos;
  }
}

// The zone abbreviation chunk: "UTC", "GMT" with an optional signed hour under 24,
// a signed two-digit hour under 24, or three uppercase letters not followed by a
// fourth; every one of them at offset zero in UTC.
function parseZoneName(s, chunk) {
  const rest = s.value.slice(s.i);
  if (rest.startsWith('UTC')) { s.i += 3; return; }
  if (rest.startsWith('GMT')) {
    const m = /^GMT[+-]([0-9]+)/.exec(rest);
    s.i += m && Number(m[1]) < 24 ? m[0].length : 3;
    return;
  }
  if ((rest[0] === '+' || rest[0] === '-') && isDigit(rest[1]) && isDigit(rest[2])
    && Number(rest.slice(1, 3)) < 24 && !isDigit(rest[3])) { s.i += 3; return; }
  if (isUpper(rest[0]) && isUpper(rest[1]) && isUpper(rest[2]) && !isUpper(rest[3])) {
    s.i += 3;
    return;
  }
  throw s.cannot(s.i, chunk.text);
}

// A numeric zone chunk ("-0700", "Z07:00", ...): "Z" alone for the ISO spellings,
// else a sign and the pattern's fields. Offset second, minute, then hour are
// range-checked in that order, each allowed to reach 60, 60 and 24.
function parseZone(s, chunk) {
  const { value } = s;
  if (chunk.text[0] === 'Z' && value[s.i] === 'Z') { s.i += 1; s.offset = 0; return; }
  const shape = chunk.text.slice(1).replaceAll('07', 'HH').replaceAll('00', 'MM');
  const fields = { H: 0, M: 0, S: 0 };
  let seen = 0;
  const ok = (value[s.i] === '+' || value[s.i] === '-')
    && [...shape].every((ch, k) => {
      const at = value[s.i + 1 + k];
      if (ch === ':') return at === ':';
      if (!isDigit(at)) return false;
      const key = seen < 2 ? 'H' : seen < 4 ? 'M' : 'S';
      fields[key] = fields[key] * 10 + Number(at);
      seen += 1;
      return true;
    });
  if (!ok) throw s.cannot(s.i, chunk.text);
  const sign = value[s.i] === '-' ? -1 : 1;
  s.i += 1 + shape.length;
  if (fields.S > 60) throw s.range('time zone offset second');
  if (fields.M > 60) throw s.range('time zone offset minute');
  if (fields.H > 24) throw s.range('time zone offset hour');
  s.offset = sign * (fields.H * 3600 + fields.M * 60 + fields.S);
}

// The number a numeric field chunk reads: fixed width, one-or-two digits, or the
// space-padded day/day-of-year spellings.
function readField(s, chunk) {
  const fixed2 = ['month0', 'day0', 'hour120', 'minute0', 'second0', 'year2'].includes(chunk.std);
  if (chunk.std === 'year') return s.fixed(4, chunk.text);
  if (chunk.std === 'yday0') return s.fixed(3, chunk.text);
  if (chunk.std === 'daySpace' || chunk.std === 'ydaySpace') {
    const start = s.i;
    const spaces = chunk.std === 'daySpace' ? 1 : 2;
    for (let k = 0; k < spaces && s.value[s.i] === ' '; k += 1) s.i += 1;
    if (!isDigit(s.value[s.i])) throw s.cannot(start, chunk.text);
    return s.variable(chunk.text, chunk.std === 'daySpace' ? 2 : 3);
  }
  return fixed2 ? s.fixed(2, chunk.text) : s.variable(chunk.text);
}

// One numeric field chunk and its on-the-spot range check.
function parseField(s, chunk) {
  const n = readField(s, chunk);
  const range = (lo, hi, field) => { if (n < lo || n > hi) throw s.range(field); };
  switch (chunk.std) {
    case 'year': s.year = n; break;
    case 'year2': s.year = n >= 69 ? 1900 + n : 2000 + n; break;
    case 'month': case 'month0': range(1, 12, 'month'); s.month = n; s.monthSet = true; break;
    case 'day': case 'day0': case 'daySpace': s.day = n; s.daySet = true; break;
    case 'yday0': case 'ydaySpace': s.yday = n; break;
    case 'hour24': range(0, 23, 'hour'); s.hour = n; break;
    case 'hour12': case 'hour120': range(0, 12, 'hour'); s.hour = n; break;
    case 'minute': case 'minute0': range(0, 59, 'minute'); s.minute = n; break;
    default: range(0, 59, 'second'); s.second = n;
  }
}

function parseMeridiem(s, chunk) {
  const pair = s.value.slice(s.i, s.i + 2);
  const [am, pm] = chunk.std === 'pmUpper' ? ['AM', 'PM'] : ['am', 'pm'];
  if (pair !== am && pair !== pm) throw s.cannot(s.i, chunk.text);
  if (pair === am) s.am = true; else s.pm = true;
  s.i += 2;
}

function parseChunk(s, chunk, next, isLast) {
  switch (chunk.std) {
    case 'literal': parseLiteral(s, chunk, isLast); break;
    case 'monthName': s.month = parseName(s, chunk, MONTHS_SHORT) + 1; s.monthSet = true; break;
    case 'monthLong': s.month = parseName(s, chunk, MONTHS_LONG) + 1; s.monthSet = true; break;
    case 'weekday': parseName(s, chunk, DAYS_SHORT); break;
    case 'weekdayLong': parseName(s, chunk, DAYS_LONG); break;
    case 'pmUpper': case 'pmLower': parseMeridiem(s, chunk); break;
    case 'zoneName': parseZoneName(s, chunk); break;
    case 'zone': parseZone(s, chunk); break;
    case 'frac0': case 'frac9': parseFracChunk(s, chunk); break;
    default: {
      parseField(s, chunk);
      // A fractional second may follow the seconds even with no chunk for it,
      // unless the layout's next chunk is the fractional one itself.
      const fracNext = next?.std === 'frac0' || next?.std === 'frac9';
      if ((chunk.std === 'second' || chunk.std === 'second0') && !fracNext) {
        const nanos = parseFraction(s, null);
        if (nanos !== null) s.nanos = nanos;
      }
    }
  }
}

// The day-of-year, when the layout named one, against the month and day it implies;
// otherwise the day against its month. Runs only once the value is fully consumed.
function settleDate(s, fail) {
  if (s.yday === null) {
    if (s.day < 1 || s.day > daysInMonth(s.year, s.month)) throw s.range('day');
    return;
  }
  if (s.yday < 1 || s.yday > (isLeap(s.year) ? 366 : 365)) throw s.range('day-of-year');
  let month = 1;
  let day = s.yday;
  while (day > daysInMonth(s.year, month)) { day -= daysInMonth(s.year, month); month += 1; }
  const mismatch = (what) => fail(`parsing time ${quote(s.value)}: day-of-year does not match ${what}`);
  if (s.monthSet && s.month !== month) throw mismatch('month');
  if (s.daySet && s.day !== day) throw mismatch('day');
  s.month = month;
  s.day = day;
}

/** The instant `value` names under `layout`, exact Unix nanoseconds (a bigint). */
export function parseLayout(layout, value, fail) {
  const s = makeState(layout, value, fail);
  const chunks = scanLayout(layout);
  chunks.forEach((chunk, k) => parseChunk(s, chunk, chunks[k + 1], k === chunks.length - 1));
  if (s.i < value.length) fail(`parsing time ${quote(value)}: extra text: ${quote(value.slice(s.i))}`);
  settleDate(s, fail);
  if (s.pm && s.hour < 12) s.hour += 12;
  else if (s.am && s.hour === 12) s.hour = 0;
  const seconds = BigInt(daysFromCivil(s.year, s.month, s.day)) * 86400n
    + BigInt(s.hour * 3600 + s.minute * 60 + s.second - s.offset);
  const ns = seconds * 1000000000n + BigInt(s.nanos);
  if (ns < MIN_NS || ns > MAX_NS) fail('time outside of valid range');
  return ns;
}
