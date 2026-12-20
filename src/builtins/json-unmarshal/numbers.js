// The numbers OPA v1.23.0 will not take from json.unmarshal (ast.NumberChecked): a number written with an exponent
// whose value, read as Go's big.Float reads it (64 bits of mantissa), has a binary exponent beyond +-1e5 is "number
// too big"; one big.Float cannot read at all (its exponent past int64, or its binary exponent past int32) is "invalid
// float". A number whose exponent is small next to its length is let through unchecked, as OPA does, int64 wrap-around
// of that test included. Decimal values are compared exactly here (BigInt), where OPA's rounding could matter.

import { RegoNumber } from '../../core/number.js';
import { RegoObject } from '../../core/value.js';

const MAX_EXP = 100000n;
const INT64 = [-(2n ** 63n), 2n ** 63n - 1n];
const INT32 = [-(2n ** 31n), 2n ** 31n - 1n];
const LOG2_10 = Math.log2(10);
const LOG2_5 = Math.log2(5);
// Past this decimal exponent 5^n overflows a big.Float (its binary exponent passes 2^31 - 1).
const POW5_OVERFLOW = Math.ceil(2147483647 / LOG2_5);

const within = (x, [lo, hi]) => x >= lo && x <= hi;
const bitLength = (n) => n.toString(2).length;

// Go's smallExponent: true lets the number through unchecked.
function smallExponent(text, at) {
  const exp = BigInt(text.slice(at + 1));
  if (!within(exp, INT64)) return false;
  const magnitude = BigInt.asIntN(64, exp < 0n ? -exp : exp);
  return BigInt.asIntN(64, BigInt(at) + magnitude) <= 25000n;
}

// Whether num / den (positive bigints) rounds up to 2^e at 64 bits of mantissa, given 2^(e-1) <= num/den < 2^e.
function roundsUp(num, den, e) {
  // num/den >= 2^e * (1 - 2^-65)  <=>  num * 2^65 >= den * (2^65 - 1) * 2^e
  const left = num << 65n;
  const right = den * ((1n << 65n) - 1n);
  return e >= 0n ? left >= right << e : left << -e >= right;
}

// The binary exponent big.Float's MantExp gives num / den once rounded to 64 bits.
function mantExp(num, den) {
  let e = BigInt(bitLength(num) - bitLength(den));
  const atLeast = e >= 0n ? num >= den << e : num << -e >= den;
  if (atLeast) e += 1n;
  return roundsUp(num, den, e) ? e + 1n : e;
}

// The verdict on digits x 10^exp5: decided on an estimate far from the bounds, exactly near them.
function verdict(digits, exp5) {
  const approx = Math.log2(Number(`0.${digits.slice(0, 17)}`)) + digits.length * LOG2_10 + Number(exp5) * LOG2_10;
  // Divided by 5^n past a big.Float's range, or below its smallest exponent (-2^31), the value underflows to zero.
  if (exp5 < 0n && (-exp5 >= BigInt(POW5_OVERFLOW) || approx < -2147483649)) return null;
  if (Math.abs(approx) > 200000) return 'number too big';
  if (Math.abs(approx) < 50000) return null;
  const e = exp5 >= 0n ? mantExp(BigInt(digits) * 10n ** exp5, 1n) : mantExp(BigInt(digits), 10n ** -exp5);
  return e > MAX_EXP || e < -MAX_EXP ? 'number too big' : null;
}

/** Why OPA refuses the number text `text` ('number too big', 'invalid float'), or null. */
export function numberRefusal(text) {
  const at = text.search(/[eE]/);
  if (at < 0 || smallExponent(text, at)) return null;
  const m = /^-?([0-9]+)(?:\.([0-9]+))?[eE]([+-]?[0-9]+)$/.exec(text);
  const frac = m[2] ?? '';
  const exp = BigInt(m[3]);
  if (!within(exp, INT64)) return 'invalid float';
  const digits = (m[1] + frac).replace(/^0+/, '');
  if (digits === '') return null;
  const exp2 = BigInt(bitLength(BigInt(digits)) - frac.length) + exp;
  if (!within(exp2, INT32)) return 'invalid float';
  return verdict(digits, exp - BigInt(frac.length));
}

/** The refusal of the first number in `value` OPA refuses (in its order), or null. */
export function firstRefusal(value) {
  const todo = [value];
  while (todo.length > 0) {
    const v = todo.pop();
    if (v instanceof RegoNumber) {
      const why = numberRefusal(v.text);
      if (why !== null) return why;
    } else if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) todo.push(v[i]);
    } else if (v instanceof RegoObject) {
      const vals = v.entries().map((e) => e[1]);
      for (let i = vals.length - 1; i >= 0; i--) todo.push(vals[i]);
    }
  }
  return null;
}
