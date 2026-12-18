// L091-time-layout: time.parse_ns and time.format with Go's reference layouts, in UTC.
// Its row is in DESIGN.md "Leaves". OPA v1.23.0 hands both a layout that is either a
// Go layout proper or one of the named layouts below, expanded before use (the parse
// error names the expansion, never the name). time.parse_ns(layout, value) is Go's
// time.Parse in UTC returning exact Unix nanoseconds, refusing an instant outside
// the int64 nanosecond range with "time outside of valid range". time.format takes
// the nanoseconds alone, or [ns, time zone], or [ns, time zone, layout]; a missing
// or empty layout is RFC3339Nano, an empty zone is UTC, and this leaf's zones are
// the UTC ones DESIGN.md allows ("UTC", "", "Local", "Etc/UTC", and "GMT" under its
// own name) - any other name is OPA's "unknown time zone <name>", checked before the
// timestamp itself, whose refusal (a non-integer, or past int64 either way) is
// "timestamp too big". Extra array elements are ignored, as OPA ignores them.

import { decimalOf, num } from '../core/number.js';
import { builtinError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isString, typeName } from '../core/value.js';
import { formatLayout } from './time-layout/format.js';
import { parseLayout } from './time-layout/parse.js';
import { civilOf } from './time-rfc3339.js';

const NAMED = {
  ANSIC: 'Mon Jan _2 15:04:05 2006',
  UnixDate: 'Mon Jan _2 15:04:05 MST 2006',
  RubyDate: 'Mon Jan 02 15:04:05 -0700 2006',
  RFC822: '02 Jan 06 15:04 MST',
  RFC822Z: '02 Jan 06 15:04 -0700',
  RFC850: 'Monday, 02-Jan-06 15:04:05 MST',
  RFC1123: 'Mon, 02 Jan 2006 15:04:05 MST',
  RFC1123Z: 'Mon, 02 Jan 2006 15:04:05 -0700',
  RFC3339: '2006-01-02T15:04:05Z07:00',
  RFC3339Nano: '2006-01-02T15:04:05.999999999Z07:00',
};
const MIN_NS = -9223372036854775808n;
const MAX_NS = 9223372036854775807n;
const expand = (layout) => NAMED[layout] ?? layout;

function parseNs([layout, value]) {
  operandOf('time.parse_ns', 1, layout, 'string');
  operandOf('time.parse_ns', 2, value, 'string');
  const fail = (message) => { throw builtinError('time.parse_ns', message); };
  return num(parseLayout(expand(layout), value, fail));
}

// The exact int64 nanoseconds of a Rego number, or "timestamp too big": OPA reads
// the operand with json.Number's Int64, so 1e3 and 1000.0 stand, 1000.5 does not.
function nsOf(value) {
  const d = decimalOf(value);
  if (d.sign === 0) return 0n;
  const zeros = d.exp - BigInt(d.digits.length);
  if (zeros < 0n || d.exp > 19n) throw builtinError('time.format', 'timestamp too big');
  const ns = BigInt(d.sign) * BigInt(d.digits) * 10n ** zeros;
  if (ns < MIN_NS || ns > MAX_NS) throw builtinError('time.format', 'timestamp too big');
  return ns;
}

function format([arg]) {
  let ns = arg;
  let tz = '';
  let layout = '';
  if (isArray(arg) && arg.length > 0) {
    [ns, tz = '', layout = ''] = arg;
    if (!isNumber(ns)) throw operandTypeError('time.format', 1, ns, 'number');
    if (!isString(tz)) throw operandTypeError('time.format', 1, tz, 'string');
    if (!isString(layout)) throw operandTypeError('time.format', 1, layout, 'string');
  } else if (!isNumber(arg)) {
    throw operandError('time.format', 1,
      `must be either number (ns) or [number (ns), string (tz)] but got ${typeName(arg)}`);
  }
  const zoneName = tz === 'GMT' ? 'GMT' : 'UTC';
  if (!['', 'UTC', 'Local', 'Etc/UTC', 'GMT'].includes(tz)) {
    throw builtinError('time.format', `unknown time zone ${tz}`);
  }
  const text = layout === '' ? NAMED.RFC3339Nano : expand(layout);
  return formatLayout(text, civilOf(nsOf(ns)), zoneName);
}

defineBuiltin('time.parse_ns', { fn: parseNs });
defineBuiltin('time.format', { fn: format });
