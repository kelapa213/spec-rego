// strconv.FormatFloat(v, fmt, prec, 64) for a finite float64 (Go 1.26 internal/strconv/ftoa.go): the formats b, e,
// E, f, g, G, x, X. A close port of Go's strconv: Copyright The Go Authors, BSD-3-Clause licence. The digits are exact:
// the shortest that read back as v (JavaScript's own, which is the shortest and the closest, as Go's), or the exact
// decimal expansion of v rounded half to even, as Go's correctly rounded paths give.

import { formatHex } from './ftoa-hex.js';

const view = new DataView(new ArrayBuffer(8));

/** v's sign, its 53-bit mantissa (implicit bit included) and exponent: |v| = mant * 2^(exp - 52). */
export function floatParts(v) {
  view.setFloat64(0, v);
  const hi = view.getUint32(0);
  const lo = view.getUint32(4);
  const neg = hi >>> 31 === 1;
  const field = (hi >>> 20) & 0x7ff;
  let mant = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  if (field !== 0) mant |= 1n << 52n;
  return { neg, mant, exp: (field === 0 ? 1 : field) - 1023 };
}

// The exact decimal digits of |v| (not zero): {d, dp} with |v| = 0.d x 10^dp, d without trailing zeros.
function exactDigits(mant, exp) {
  const e2 = exp - 52;
  let d;
  let dp;
  if (e2 >= 0) {
    d = (mant << BigInt(e2)).toString();
    dp = d.length;
  } else {
    d = (mant * 5n ** BigInt(-e2)).toString();
    dp = d.length + e2;
  }
  return { d: d.replace(/0+$/, ''), dp };
}

// The shortest digits that read back as |v| (not zero).
function shortestDigits(v) {
  const [m, e] = Math.abs(v).toExponential().split('e');
  return { d: m.replace('.', ''), dp: Number(e) + 1 };
}

// Go's decimal.Round(n): to n digits, half to even.
function roundDigits({ d, dp }, n) {
  if (n < 0 || n >= d.length) return { d, dp };
  const half = d[n] === '5' && n + 1 === d.length;
  const up = half ? n > 0 && (d.charCodeAt(n - 1) - 48) % 2 === 1 : d[n] >= '5';
  if (!up) return { d: d.slice(0, n).replace(/0+$/, ''), dp };
  let i = n - 1;
  while (i >= 0 && d[i] === '9') i--;
  if (i < 0) return { d: '1', dp: dp + 1 };
  return { d: d.slice(0, i) + String.fromCharCode(d.charCodeAt(i) + 1), dp };
}

function fmtE(neg, { d, dp }, prec, ch) {
  let s = (neg ? '-' : '') + (d.length > 0 ? d[0] : '0');
  if (prec > 0) s += `.${d.slice(1, prec + 1).padEnd(prec, '0')}`;
  let exp = d.length === 0 ? 0 : dp - 1;
  const sign = exp < 0 ? '-' : '+';
  exp = Math.abs(exp);
  return `${s}${ch}${sign}${exp < 10 ? '0' : ''}${exp}`;
}

function fmtF(neg, { d, dp }, prec) {
  let s = neg ? '-' : '';
  s += dp > 0 ? d.slice(0, dp).padEnd(dp, '0') : '0';
  if (prec > 0) {
    let frac = '';
    for (let i = 0; i < prec; i++) {
      const j = dp + i;
      frac += j >= 0 && j < d.length ? d[j] : '0';
    }
    s += `.${frac}`;
  }
  return s;
}

// formatDigits' %g: %e for an exponent below -4 or at least the precision (6 for the shortest), else %f.
function fmtG(neg, digs, prec, shortest, ch) {
  const nd = digs.d.length;
  let eprec = prec;
  if (eprec > nd && nd >= digs.dp) eprec = nd;
  if (shortest) eprec = 6;
  const exp = digs.dp - 1;
  if (exp < -4 || exp >= eprec) return fmtE(neg, digs, (prec > nd ? nd : prec) - 1, ch === 'g' ? 'e' : 'E');
  return fmtF(neg, digs, Math.max((prec > digs.dp ? nd : prec) - digs.dp, 0));
}

function formatDigits(neg, digs, prec, fmt, shortest) {
  if (fmt === 'e' || fmt === 'E') return fmtE(neg, digs, prec, fmt);
  if (fmt === 'f') return fmtF(neg, digs, prec);
  return fmtG(neg, digs, prec, shortest, fmt);
}

// The precision of a shortest form, by format (genericFtoa's "shortest" switch).
function shortestPrec(digs, fmt) {
  if (fmt === 'e' || fmt === 'E') return Math.max(digs.d.length - 1, 0);
  if (fmt === 'f') return Math.max(digs.d.length - digs.dp, 0);
  return digs.d.length;
}

function roundedDigits(digs, prec, fmt) {
  if (fmt === 'e' || fmt === 'E') return [roundDigits(digs, prec + 1), prec];
  if (fmt === 'f') return [roundDigits(digs, digs.dp + prec), prec];
  const p = prec === 0 ? 1 : prec;
  return [roundDigits(digs, p), p];
}

/** strconv.FormatFloat(v, fmt, prec, 64); prec -1 is the shortest. */
export function formatFloat(v, fmt, prec) {
  const { neg, mant, exp } = floatParts(v);
  if (fmt === 'b') return `${neg ? '-' : ''}${mant}p${exp - 52 >= 0 ? '+' : ''}${exp - 52}`;
  if (fmt === 'x' || fmt === 'X') return formatHex(neg, mant, exp, prec, fmt);
  const shortest = prec < 0;
  if (mant === 0n) return formatDigits(neg, { d: '', dp: 0 }, prec, fmt, shortest);
  if (shortest) {
    const digs = shortestDigits(v);
    return formatDigits(neg, digs, shortestPrec(digs, fmt), fmt, true);
  }
  const [digs, p] = roundedDigits(exactDigits(mant, exp), prec, fmt);
  return formatDigits(neg, digs, p, fmt, false);
}
