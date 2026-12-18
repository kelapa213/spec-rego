// Shared timestamp operand parsing for L092-time-parts and L093-time-arith
// (G04-calendar). OPA v1.23.0's parseTime, probed against the binary: the operand
// is either a number of nanoseconds or an array whose first element is that number
// and whose optional second element is a time zone name (further elements are
// ignored). This campaign passes a zone only as "UTC" or "" (DESIGN.md), both
// meaning UTC here; any other name refuses as the builtin error
// "unknown time zone <name>", checked before the nanoseconds themselves. The
// nanoseconds must be an exact integer inside the int64 range (1.0, 1.5e9 and
// 0e999 are integers; 1.5 and 9223372036854775808 are not), and anything else
// refuses as the builtin error "timestamp too big". Type refusals are
// eval_type_error in OPA's words: a non-number, non-array operand (or an empty
// array) "must be either number (ns) or [number (ns), string (tz)] but got
// <type>", a bad first element "must be number but got <type>", a bad second
// "must be string but got <type>", all under the operand position of the whole
// timestamp.

import { decimalOf } from '../../core/number.js';
import { builtinError, operandError } from '../../core/operands.js';
import { isArray, isNumber, typeName } from '../../core/value.js';

const MIN_NS = -9223372036854775808n;
const MAX_NS = 9223372036854775807n;

// The exact int64 nanoseconds of the number `value`, or "timestamp too big".
function exactNs(name, value) {
  const d = decimalOf(value);
  if (d.sign === 0) return 0n;
  const zeros = d.exp - BigInt(d.digits.length);
  if (zeros < 0n || d.exp > 19n) throw builtinError(name, 'timestamp too big');
  const ns = BigInt(d.sign) * BigInt(d.digits) * 10n ** zeros;
  if (ns < MIN_NS || ns > MAX_NS) throw builtinError(name, 'timestamp too big');
  return ns;
}

/** The nanoseconds (bigint) named by operand `pos` of builtin `name`, in UTC. */
export function timestampOf(name, pos, value) {
  if (!isArray(value)) {
    if (!isNumber(value)) {
      throw operandError(name, pos,
        `must be either number (ns) or [number (ns), string (tz)] but got ${typeName(value)}`);
    }
    return exactNs(name, value);
  }
  if (value.length === 0) {
    throw operandError(name, pos,
      'must be either number (ns) or [number (ns), string (tz)] but got array');
  }
  const ns = value[0];
  if (!isNumber(ns)) {
    throw operandError(name, pos, `must be number but got ${typeName(ns)}`);
  }
  if (value.length >= 2) {
    const tz = value[1];
    if (typeof tz !== 'string') {
      throw operandError(name, pos, `must be string but got ${typeName(tz)}`);
    }
    if (!['', 'UTC', 'Local', 'Etc/UTC', 'GMT'].includes(tz)) throw builtinError(name, `unknown time zone ${tz}`);
  }
  return exactNs(name, ns);
}
