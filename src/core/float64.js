// Shared 64-bit binary floats for the rounding, to-number and units leaves
// (src/core/**, so each of those units can carry it; identical in all three).
// 64-bit binary floats: Go math/big.Float at precision 64, ToNearestEven (OPA v1.23.0
// v1/topdown/arithmetic.go: NumberToFloat parses with SetString on a zero-precision Float,
// which sets precision 64; each operation rounds its exact result to 64 bits; FloatToNumber
// prints the shortest decimal that round-trips, 'f' for integers, 'g' otherwise).
// A value is {neg, mant, exp}: (-1)^neg * mant * 2^exp. mant == 0n is zero (exp 0n, neg kept
// for -0); otherwise 2^63 <= mant < 2^64.

import { decimalOf } from './number.js';

const TOP = 1n << 63n;
const MAXM = 1n << 64n;

/** The bit length of a positive bigint. */
function bitLen(n) {
  return BigInt(n.toString(2).length);
}

/** Round n/d (both > 0n) to the nearest integer, ties to even. */
function roundDiv(n, d) {
  const q = n / d;
  const r = n % d;
  const twice = 2n * r;
  if (twice > d) return q + 1n;
  if (twice < d) return q;
  return q % 2n === 0n ? q : q + 1n;
}

// Round the positive value num * 2^e2 to 64 significant bits, ToNearestEven.
function roundScaled(num, e2) {
  const bl = bitLen(num);
  if (bl <= 64) {
    const shift = 64n - BigInt(bl);
    return { mant: num << shift, exp: e2 - shift };
  }
  const shift = BigInt(bl) - 64n;
  const q = num >> shift;
  const r = num - (q << shift);
  const top = 1n << shift;
  const twice = 2n * r;
  let m;
  if (twice > top) m = q + 1n;
  else if (twice < top) m = q;
  else m = q % 2n === 0n ? q : q + 1n;
  if (m === MAXM) return { mant: TOP, exp: e2 + shift + 1n };
  return { mant: m, exp: e2 + shift };
}

// Round the positive value (num/den) * 2^e2 to 64 significant bits, ToNearestEven.
function roundFrac(num, den, e2) {
  const k = bitLen(num) - bitLen(den);
  let floor;
  if (k >= 0n) floor = num >= den * (1n << k) ? k : k - 1n;
  else floor = num * (1n << (-k)) >= den ? k : k - 1n;
  const exp = floor + e2 - 63n;
  const s = 63n - floor;
  let m;
  if (s >= 0n) m = roundDiv(num * (1n << s), den);
  else m = roundDiv(num, den * (1n << (-s)));
  if (m === MAXM) return { mant: TOP, exp: exp + 1n };
  return { mant: m, exp };
}

/** The 64-bit float of the RegoNumber `n` (Go big.Float SetString, precision 64). */
export function parseF64(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return { neg: n.text.startsWith('-'), mant: 0n, exp: 0n };
  let digs = d.digits;
  let e10 = d.exp - BigInt(digs.length);
  if (e10 > 1000000n || e10 < -1000000n || digs.length > 1000000) {
    const keep = digs.slice(0, 40);
    e10 += BigInt(digs.length - keep.length);
    digs = keep;
  }
  let num;
  let den = 1n;
  if (e10 >= 0n) num = BigInt(digs) * 10n ** e10;
  else { num = BigInt(digs); den = 10n ** (-e10); }
  const f = roundFrac(num, den, 0n);
  return { neg: d.sign < 0, mant: f.mant, exp: f.exp };
}

/** a + b, exact then rounded to 64 bits; an exact zero is +0. */
export function addF64(a, b) {
  if (a.mant === 0n && b.mant === 0n) return { neg: false, mant: 0n, exp: 0n };
  if (a.mant === 0n) return { neg: b.neg, mant: b.mant, exp: b.exp };
  if (b.mant === 0n) return { neg: a.neg, mant: a.mant, exp: a.exp };
  const e = a.exp < b.exp ? a.exp : b.exp;
  const sa = a.neg ? -1n : 1n;
  const sb = b.neg ? -1n : 1n;
  let num = sa * (a.mant << (a.exp - e)) + sb * (b.mant << (b.exp - e));
  if (num === 0n) return { neg: false, mant: 0n, exp: 0n };
  const neg = num < 0n;
  if (neg) num = -num;
  const f = roundScaled(num, e);
  return { neg, mant: f.mant, exp: f.exp };
}

/** a - b. */
export function subF64(a, b) {
  return addF64(a, { neg: !b.neg, mant: b.mant, exp: b.exp });
}

/** a * b, exact then rounded to 64 bits; a zero result takes the xor sign. */
export function mulF64(a, b) {
  const neg = a.neg !== b.neg;
  if (a.mant === 0n || b.mant === 0n) return { neg, mant: 0n, exp: 0n };
  const f = roundScaled(a.mant * b.mant, a.exp + b.exp);
  return { neg, mant: f.mant, exp: f.exp };
}

/** a / b, exact then rounded to 64 bits (b is never zero here); a zero result takes the xor sign. */
export function divF64(a, b) {
  const neg = a.neg !== b.neg;
  if (a.mant === 0n) return { neg, mant: 0n, exp: 0n };
  const f = roundFrac(a.mant, b.mant, a.exp - b.exp);
  return { neg, mant: f.mant, exp: f.exp };
}

/** Whether the float is an integer (zero counts). */
export function isIntF64(f) {
  if (f.mant === 0n || f.exp >= 0n) return true;
  // A negative exponent still holds an integer when the mantissa carries enough
  // trailing zero bits (1e10 at 64 bits: the value is whole, the exponent is not).
  return f.exp > -64n && f.mant % (1n << (-f.exp)) === 0n;
}

// The exact decimal of the positive dyadic value n * 2^e2: {digits, exp10} with
// value = 0.digits * 10^exp10, digits without trailing zeros (Go math/big decimal.init).
function decimalOfDyadic(n, e2) {
  let d;
  let exp10;
  if (e2 >= 0n) {
    d = n * (1n << e2);
    exp10 = d.toString().length;
  } else {
    d = n * 5n ** (-e2);
    exp10 = d.toString().length + Number(e2);
  }
  const digits = d.toString().replace(/0+$/, '');
  return { digits, exp10 };
}

// Round `digits` (no trailing zeros) to n significant digits, ties to even (Go decimal.round).
function roundDigits(digits, exp10, n) {
  if (n >= digits.length) return { digits, exp10 };
  if (shouldRoundUp(digits, n)) return roundUpDigits(digits, exp10, n);
  return roundDownDigits(digits, exp10, n);
}

function shouldRoundUp(digits, n) {
  if (digits[n] === '5' && n + 1 === digits.length) return n > 0 && (digits.charCodeAt(n - 1) - 48) % 2 === 1;
  return digits[n] >= '5';
}

function roundUpDigits(digits, exp10, n) {
  let k = n;
  while (k > 0 && digits[k - 1] === '9') k -= 1;
  if (k === 0) return { digits: '1', exp10: exp10 + 1 };
  return { digits: digits.slice(0, k - 1) + String(Number(digits[k - 1]) + 1), exp10 };
}

function roundDownDigits(digits, exp10, n) {
  return { digits: digits.slice(0, n).replace(/0+$/, ''), exp10 };
}

// The shortest decimal that parses back to `f` at precision 64 (Go math/big roundShortest):
// the exact decimal expansion walked against the value +/- half an ulp.
function shortest(f) {
  const v = decimalOfDyadic(f.mant, f.exp);
  const lower = decimalOfDyadic(2n * f.mant - 1n, f.exp - 1n);
  const upper = decimalOfDyadic(2n * f.mant + 1n, f.exp - 1n);
  const inclusive = f.mant % 2n === 0n;
  const vd = v.digits;
  const at = (s, i) => (i < s.length ? s[i] : '0');
  for (let i = 0; i < vd.length; i += 1) {
    const m = vd[i];
    const l = at(lower.digits, i);
    const u = at(upper.digits, i);
    const okdown = l !== m || (inclusive && i + 1 === lower.digits.length);
    const okup = m !== u && (inclusive || m.charCodeAt(0) + 1 < u.charCodeAt(0) || i + 1 < upper.digits.length);
    if (okdown && okup) return roundDigits(vd, v.exp10, i + 1);
    if (okdown) return roundDownDigits(vd, v.exp10, i + 1);
    if (okup) return roundUpDigits(vd, v.exp10, i + 1);
  }
  return v;
}

// %e: d.ddddde+-dd, at least two exponent digits (Go math/big fmtE).
function fmtE(digits, exp10, prec) {
  let out = digits.length > 0 ? digits[0] : '0';
  if (prec > 0) {
    out += '.';
    const m = Math.min(digits.length, prec + 1);
    if (1 < m) out += digits.slice(1, m);
    for (let i = m; i <= prec; i += 1) out += '0';
  }
  const e = exp10 - 1;
  out += `e${e < 0 ? '-' : '+'}`;
  const ae = Math.abs(e);
  if (ae < 10) out += '0';
  return out + String(ae);
}

// %f: ddddddd.ddddd (Go math/big fmtF).
function fmtF(digits, exp10, prec) {
  let out = '';
  if (exp10 > 0) {
    const m = Math.min(digits.length, exp10);
    out += digits.slice(0, m);
    for (let i = m; i < exp10; i += 1) out += '0';
  } else out += '0';
  if (prec > 0) {
    out += '.';
    for (let i = 0; i < prec; i += 1) {
      const j = exp10 + i;
      out += j >= 0 && j < digits.length ? digits[j] : '0';
    }
  }
  return out;
}

/** The Rego text of the float (Go FloatToNumber: 'f' for integers, 'g' otherwise, prec -1). */
export function floatText(f) {
  if (f.mant === 0n) return f.neg ? '-0' : '0';
  const s = shortest(f);
  const sign = f.neg ? '-' : '';
  if (isIntF64(f)) return sign + fmtF(s.digits, s.exp10, Math.max(s.digits.length - s.exp10, 0));
  const exp = s.exp10 - 1;
  if (exp < -4 || exp >= 6) return sign + fmtE(s.digits, s.exp10, s.digits.length - 1);
  return sign + fmtF(s.digits, s.exp10, Math.max(s.digits.length - s.exp10, 0));
}
