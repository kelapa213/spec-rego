// L093-time-arith: time.add_date and time.diff in UTC. Its row is in DESIGN.md
// "Leaves". Both take timestamp operands as in time-parts/parse.js (a nanosecond
// number, or [nanoseconds, zone] with the zone "UTC" or "").
//
// time.add_date(ns, years, months, days) is Go's calendar addition: the counts are
// added to the civil year, month and day, then normalised the Go way, so a month
// past December carries into the year and a day past the end of its month rolls
// into the next (2023-01-31 plus one month is 2023-03-03; 2024-02-29 plus one
// year is 2025-03-01), keeping the clock and nanoseconds. The counts are read
// from the number text as OPA reads them, probed: a plain integer text inside
// int64, or a decimal-point text of at most 18 digits whose fraction is all
// zeros (1.0 and 100.00 count; 1e3, 1.5 and 9223372036854775808 do not), and
// anything else is the eval_type_error "operand <pos> must be integer number but
// got floating-point number" (a non-number: "must be number but got <type>").
// The addition itself is Go int64 arithmetic and wraps as Go wraps: counts near
// the int64 ends can land back inside the valid range (adding 9223372036854775807
// years to the epoch gives -31487616000000000), so the civil date is rebuilt with
// the same wrapping normalisation and day count Go uses, including the 10368
// second shift Go leaves on a negative normalised year. A result outside the
// int64 nanosecond range is the builtin error "time outside of valid range".
//
// time.diff(ns1, ns2) is the calendar difference [years, months, days, hours,
// minutes, seconds] between the two instants, always non-negative (the earlier
// instant is taken first, whichever operand it is) and ignoring nanoseconds
// within the second. It is field subtraction with borrowing: seconds borrow 60
// from minutes, minutes 60 from hours, hours 24 from days, days borrow the
// length of the earlier instant's month, and months borrow 12 from years, so
// 2023-01-31 to 2023-02-28 is [0, 0, 28, 0, 0, 0], not one month.

import { num } from '../core/number.js';
import { builtinError, operandError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber, typeName } from '../core/value.js';
import { civilOf } from './time-rfc3339.js';
import { timestampOf } from './time-parts/parse.js';

const NAME = 'time.add_date';
const MIN_I64 = -9223372036854775808n;
const MAX_I64 = 9223372036854775807n;
// The whole seconds of the int64 nanosecond ends: the least instant is
// -9223372037 seconds and 145224192 nanoseconds, the greatest 9223372036
// seconds and 854775807 nanoseconds.
const MIN_SEC = -9223372037n;
const MAX_SEC = 9223372036n;

// Wrap a bigint into the signed int64 range, as Go int arithmetic does.
function wrap(x) {
  const m = x % 18446744073709551616n;
  if (m > MAX_I64) return m - 18446744073709551616n;
  if (m < MIN_I64) return m + 18446744073709551616n;
  return m;
}

// The count at operand `pos`, read from its number text as OPA reads it.
function countOf(pos, value) {
  if (!isNumber(value)) {
    throw operandError(NAME, pos, `must be number but got ${typeName(value)}`);
  }
  const text = value.text;
  let out = null;
  if (/^-?[0-9]+$/.test(text)) {
    const n = BigInt(text);
    if (n >= MIN_I64 && n <= MAX_I64) out = n;
  } else {
    const m = /^(-?[0-9]+)\.([0-9]+)$/.exec(text);
    if (m !== null && m[1].replace('-', '').length + m[2].length <= 18
      && /^0+$/.test(m[2])) out = BigInt(m[1]);
  }
  if (out === null) {
    throw operandError(NAME, pos,
      'must be integer number but got floating-point number');
  }
  return out;
}

// Go's normalisation of a pair: `hi` and `lo` with `lo` brought into [0, base),
// every step wrapping in int64. Bigint division truncates toward zero, as Go's does.
function norm(hi, lo, base) {
  if (lo < 0n) {
    const n = wrap(-lo - 1n) / base + 1n;
    hi = wrap(hi - n);
    lo = wrap(lo + wrap(n * base));
  }
  if (lo >= base) {
    const n = lo / base;
    hi = wrap(hi + n);
    lo = wrap(lo - wrap(n * base));
  }
  return [hi, lo];
}

// Whole seconds from the epoch to a civil time whose fields may be far outside
// their usual ranges (a huge year, a day past the month's end), computed with
// Go's wrapping int64 day count: March-based era arithmetic, each operation
// wrapping. A negative normalised year carries Go's 10368 second shift.
function unixSeconds(year, month, day, hour, minute, second) {
  let y = year;
  let m = month;
  if (m <= 2n) {
    y = wrap(y - 1n);
    m = wrap(m + 12n);
  }
  let era = y / 400n;
  if (y < 0n && y % 400n !== 0n) era = wrap(era - 1n);
  const yoe = wrap(y - wrap(era * 400n));
  const doy = wrap(wrap((153n * wrap(m - 3n) + 2n) / 5n + day) - 1n);
  const doe = wrap(wrap(wrap(yoe * 365n) + yoe / 4n) - yoe / 100n + doy);
  const days = wrap(wrap(era * 146097n) + doe - 719468n);
  let sec = wrap(wrap(wrap(days * 86400n) + BigInt(hour) * 3600n)
    + BigInt(minute) * 60n + BigInt(second));
  if (year < 0n) sec = wrap(sec + 10368n);
  return sec;
}

function addDate([value, years, months, days]) {
  const c = civilOf(timestampOf(NAME, 1, value));
  const y = countOf(2, years);
  const mo = countOf(3, months);
  const d = countOf(4, days);
  const year0 = wrap(BigInt(c.year) + y);
  const month0 = wrap(BigInt(c.month) + mo);
  const day = wrap(BigInt(c.day) + d);
  const [year, m] = norm(year0, wrap(month0 - 1n), 12n);
  const sec = unixSeconds(year, m + 1n, day, c.hour, c.minute, c.second);
  const nanos = BigInt(c.nanos);
  if (sec < MIN_SEC || sec > MAX_SEC
    || (sec === MAX_SEC && nanos > 854775807n)
    || (sec === MIN_SEC && nanos < 145224192n)) {
    throw builtinError(NAME, 'time outside of valid range');
  }
  return num(sec * 1000000000n + nanos);
}

// Days in a month of a year (proleptic Gregorian; the year here is 1677-2262).
function daysInMonth(year, month) {
  if (month === 2) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  }
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function diff([a, b]) {
  let ns1 = timestampOf('time.diff', 1, a);
  let ns2 = timestampOf('time.diff', 2, b);
  if (ns1 > ns2) [ns1, ns2] = [ns2, ns1];
  const c1 = civilOf(ns1);
  const c2 = civilOf(ns2);
  let year = c2.year - c1.year;
  let month = c2.month - c1.month;
  let day = c2.day - c1.day;
  let hour = c2.hour - c1.hour;
  let minute = c2.minute - c1.minute;
  let second = c2.second - c1.second;
  if (second < 0) { second += 60; minute -= 1; }
  if (minute < 0) { minute += 60; hour -= 1; }
  if (hour < 0) { hour += 24; day -= 1; }
  if (day < 0) { day += daysInMonth(c1.year, c1.month); month -= 1; }
  if (month < 0) { month += 12; year -= 1; }
  return arrayOf([year, month, day, hour, minute, second].map((n) => num(n)));
}

defineBuiltin('time.add_date', { fn: addDate });
defineBuiltin('time.diff', { fn: diff });
