// L090-time-rfc3339: time.parse_rfc3339_ns in UTC. Its row is in DESIGN.md "Leaves".
// OPA v1.23.0 parses with Go's time.Parse("2006-01-02T15:04:05Z07:00", s) and returns the
// instant's Unix nanoseconds, refusing instants outside the int64 nanosecond range with
// "time outside of valid range". This leaf reproduces Go's parser for that one layout,
// probed against the binary, including its quirks:
//   - the year is exactly four digits (0000-9999, proleptic Gregorian, year 0 is leap);
//     month, day, minute, second and both zone-offset fields are exactly two digits,
//     but the hour is one or two digits ("T0:00:00Z" parses, "T123:00:00Z" does not);
//   - the separators are literal "-" and "T" (lowercase "t"/"z" and a space refuse);
//   - a fractional second may follow the seconds even though the layout has none: "." or
//     "," plus one or more digits, truncated (never rounded) past nanosecond precision;
//     a separator with no digit after it is not consumed and fails as the zone;
//   - the zone is "Z" or a signed "hh:mm" offset; Go accepts offset hours up to 24 and
//     offset minutes up to 60 ("+24:60" is a 25-hour offset), checking the minute's
//     range before the hour's;
//   - month (1-12), hour (0-23), minute/second (0-59, no leap second) and the offset
//     ranges refuse as soon as the field is read, before later syntax; the day's range
//     (against the month's length, leap years included) refuses only after the whole
//     string, extra text included, has been consumed;
//   - errors are Go's ParseError texts letter for letter: `parsing time <q> as
//     "2006-01-02T15:04:05Z07:00": cannot parse <q> as <q>` (the unconsumed suffix and
//     the layout element), `parsing time <q>: <field> out of range`, and `parsing time
//     <q>: extra text: <q>`, where <q> is Go's quoting for parse errors: printable ASCII (DEL included)
//     kept, '"' and '\' escaped, every other UTF-8 byte as \xhh. All are
//     eval_builtin_error under the builtin's name; a non-string operand is the usual
//     eval_type_error from operandOf. Whether either stops the query is the evaluator's
//     strict switch, never this leaf's.
// The result is exact: days are counted with the civil calendar algorithm in integers
// and the nanoseconds assembled as a bigint, so the int64 extremes
// (1677-09-21T00:12:43.145224192Z and 2262-04-11T23:47:16.854775807Z, in any offset
// spelling of the same instant) come out digit for digit as a RegoNumber.

import { InternalError } from '../core/errors.js';
import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_rfc3339_ns';
const LAYOUT = '2006-01-02T15:04:05Z07:00';
const MIN_NS = -9223372036854775808n;
const MAX_NS = 9223372036854775807n;
const NS_PER_SECOND = 1000000000n;
const SECONDS_PER_DAY = 86400n;

// The UTF-8 bytes of one code point (a lone surrogate reads as U+FFFD, as Go's strings do).
function utf8Bytes(cp) {
  if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
  if (cp < 0x80) return [cp];
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
}

// Go's quoting in a time.Parse error: double quotes around the text, printable ASCII
// (0x20-0x7f, DEL included) kept except '"' and '\', which are escaped, and every other byte \xhh.
function quote(text) {
  let out = '"';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp <= 0x7f && ch !== '"' && ch !== '\\') out += ch;
    else if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else for (const byte of utf8Bytes(cp)) out += `\\x${byte.toString(16).padStart(2, '0')}`;
  }
  return `${out}"`;
}

// The eval_builtin_error of a Go ParseError message, under the builtin's name.
const parseError = (message) => builtinError(NAME, message);

// Whether `year` is a leap year in the proleptic Gregorian calendar (year 0 is).
const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

// The number of days in `month` (1-12) of `year`.
function daysInMonth(year, month) {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

// Days from 1970-01-01 to the civil date year-month-day (negative before the epoch),
// by the era arithmetic of the Gregorian calendar; exact for any year a caller names.
function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

// The civil date {year, month, day} of the day `days` from 1970-01-01: the inverse of
// daysFromCivil, with the same era arithmetic run backwards.
function civilFromDays(days) {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

// A cursor over the text being parsed, with Go's error shapes bound to it: `cannot`
// for a layout element that does not match at the cursor, `outOfRange` for a field
// whose value Go refuses as soon as it is read.
function makeParser(text) {
  const p = { text, i: 0 };
  p.cannot = (at, element) => parseError(
    `parsing time ${quote(text)} as ${quote(LAYOUT)}: cannot parse ${quote(text.slice(at))} as ${quote(element)}`,
  );
  p.outOfRange = (field) => parseError(`parsing time ${quote(text)}: ${field} out of range`);
  p.isDigit = (at) => text[at] >= '0' && text[at] <= '9';
  p.fixed = (count, element) => {
    for (let k = 0; k < count; k += 1) if (!p.isDigit(p.i + k)) throw p.cannot(p.i, element);
    const value = Number(text.slice(p.i, p.i + count));
    p.i += count;
    return value;
  };
  p.literal = (ch) => {
    if (text[p.i] !== ch) throw p.cannot(p.i, ch);
    p.i += 1;
  };
  return p;
}

// The date and clock fields, in layout order, each range Go checks on the spot checked
// on the spot; the day's range is not one of them (see parseRFC3339).
function parseFields(p) {
  const year = p.fixed(4, '2006');
  p.literal('-');
  const month = p.fixed(2, '01');
  if (month < 1 || month > 12) throw p.outOfRange('month');
  p.literal('-');
  const day = p.fixed(2, '02');
  p.literal('T');
  if (!p.isDigit(p.i)) throw p.cannot(p.i, '15');
  const hour = p.fixed(p.isDigit(p.i + 1) ? 2 : 1, '15');
  if (hour > 23) throw p.outOfRange('hour');
  p.literal(':');
  const minute = p.fixed(2, '04');
  if (minute > 59) throw p.outOfRange('minute');
  p.literal(':');
  const second = p.fixed(2, '05');
  if (second > 59) throw p.outOfRange('second');
  return { year, month, day, hour, minute, second };
}

// The fractional second Go accepts after the seconds although the layout has none:
// "." or "," and one or more digits, truncated past nanoseconds; 0 when there is none
// (a separator with no digit after it stays for the zone to refuse).
function parseFraction(p) {
  if ((p.text[p.i] !== '.' && p.text[p.i] !== ',') || !p.isDigit(p.i + 1)) return 0;
  p.i += 1;
  const start = p.i;
  while (p.isDigit(p.i)) p.i += 1;
  return Number(p.text.slice(start, Math.min(p.i, start + 9)).padEnd(9, '0'));
}

// The zone: "Z" for UTC, or a signed hh:mm offset in seconds east of UTC. Go accepts
// offset hours to 24 and offset minutes to 60, and checks the minute before the hour.
function parseZone(p) {
  if (p.text[p.i] === 'Z') {
    p.i += 1;
    return 0;
  }
  const sign = p.text[p.i] === '-' ? -1 : 1;
  const shaped = (p.text[p.i] === '+' || p.text[p.i] === '-')
    && p.isDigit(p.i + 1) && p.isDigit(p.i + 2) && p.text[p.i + 3] === ':'
    && p.isDigit(p.i + 4) && p.isDigit(p.i + 5);
  if (!shaped) throw p.cannot(p.i, 'Z07:00');
  const offsetHour = Number(p.text.slice(p.i + 1, p.i + 3));
  const offsetMinute = Number(p.text.slice(p.i + 4, p.i + 6));
  p.i += 6;
  if (offsetMinute > 60) throw p.outOfRange('time zone offset minute');
  if (offsetHour > 24) throw p.outOfRange('time zone offset hour');
  return sign * (offsetHour * 3600 + offsetMinute * 60);
}

// The instant `text` names, as exact Unix nanoseconds (a bigint), or Go's parse error
// thrown as this builtin's eval_builtin_error. Extra text refuses before the day's
// range, which Go checks only once the whole string has been consumed.
function parseRFC3339(text) {
  const p = makeParser(text);
  const f = parseFields(p);
  const nanos = parseFraction(p);
  const offset = parseZone(p);
  if (p.i < text.length) {
    throw parseError(`parsing time ${quote(text)}: extra text: ${quote(text.slice(p.i))}`);
  }
  if (f.day < 1 || f.day > daysInMonth(f.year, f.month)) throw p.outOfRange('day');
  const seconds = BigInt(daysFromCivil(f.year, f.month, f.day)) * SECONDS_PER_DAY
    + BigInt(f.hour * 3600 + f.minute * 60 + f.second - offset);
  const ns = seconds * NS_PER_SECOND + BigInt(nanos);
  if (ns < MIN_NS || ns > MAX_NS) throw builtinError(NAME, 'time outside of valid range');
  return ns;
}

function parseRFC3339Ns(value) {
  operandOf(NAME, 1, value, 'string');
  return num(parseRFC3339(value));
}

defineBuiltin(NAME, { fn: ([value]) => parseRFC3339Ns(value) });

/**
 * civilOf(ns): the UTC civil time of the instant `ns` nanoseconds from the Unix epoch,
 * for L091-time-layout, L092-time-parts and L093-time-arith (G04) to build on.
 *
 * Contract:
 *   - `ns` is a bigint (anything else is a wiring bug and throws InternalError). The
 *     intended range is the int64 nanosecond range this leaf's builtin returns,
 *     -9223372036854775808n (1677-09-21T00:12:43.145224192Z) through
 *     9223372036854775807n (2262-04-11T23:47:16.854775807Z); the arithmetic stays exact
 *     for any bigint whose year fits a safe integer, and no range error is raised here
 *     (a caller with OPA's "time outside of valid range" to report checks its own ns).
 *   - The result is a fresh plain object of JS numbers, all integers:
 *       year    the proleptic Gregorian year (1677-2262 over the int64 range)
 *       month   1-12
 *       day     1-31, within the month
 *       hour    0-23
 *       minute  0-59
 *       second  0-59 (no leap second)
 *       nanos   0-999999999, the nanoseconds within the second
 *       weekday 0-6, Go's time.Weekday numbering: 0 is Sunday, 6 is Saturday
 *               (the epoch, 1970-01-01, is 4, Thursday)
 *       yday    1-366, Go's YearDay: January 1 is 1, December 31 is 365 or 366
 *   - Negative ns floor towards the earlier day: civilOf(-1n) is 1969-12-31
 *     23:59:59.999999999, weekday 3 (Wednesday), yday 365.
 */
export function civilOf(ns) {
  if (typeof ns !== 'bigint') throw new InternalError(`civilOf: ns is a bigint, not ${typeof ns}`);
  let seconds = ns / NS_PER_SECOND;
  let nanos = ns % NS_PER_SECOND;
  if (nanos < 0n) {
    seconds -= 1n;
    nanos += NS_PER_SECOND;
  }
  let days = seconds / SECONDS_PER_DAY;
  let secondOfDay = seconds % SECONDS_PER_DAY;
  if (secondOfDay < 0n) {
    days -= 1n;
    secondOfDay += SECONDS_PER_DAY;
  }
  const dayCount = Number(days);
  const sod = Number(secondOfDay);
  const { year, month, day } = civilFromDays(dayCount);
  return {
    year,
    month,
    day,
    hour: Math.floor(sod / 3600),
    minute: Math.floor(sod / 60) % 60,
    second: sod % 60,
    nanos: Number(nanos),
    weekday: (((dayCount % 7) + 7) % 7 + 4) % 7,
    yday: dayCount - daysFromCivil(year, 1, 1) + 1,
  };
}
