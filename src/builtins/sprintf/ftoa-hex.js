// strconv's %x and %X of a float64 (internal/strconv/ftoa.go fmtX, Go 1.26): -0x1.yyyyp+-dd, the mantissa rounded to
// prec hex digits (half to even), or as many as it needs when prec is -1. A close port of Go's strconv: Copyright The Go
// Authors, BSD-3-Clause licence. Go's uint64 arithmetic is done in bigints, kept to 64 bits where Go's overflows.

const MASK64 = (1n << 64n) - 1n;
const BIT60 = 1n << 60n;

function roundHex(mant, exp, prec) {
  const shift = BigInt(prec * 4);
  const extra = (mant << shift) & (BIT60 - 1n);
  mant >>= 60n - shift;
  if ((extra | (mant & 1n)) > 1n << 59n) mant++;
  mant <<= 60n - shift;
  if ((mant & (1n << 61n)) !== 0n) return [mant >> 1n, exp + 1];
  return [mant, exp];
}

function hexExponent(exp) {
  const sign = exp < 0 ? '-' : '+';
  const e = String(Math.abs(exp));
  return sign + (e.length < 2 ? `0${e}` : e);
}

/** fmtX: `neg`, the 53-bit `mant` and `exp` as ./ftoa.js floatParts gives them. */
export function formatHex(neg, mant, exp, prec, fmt) {
  if (mant === 0n) exp = 0;
  mant <<= 8n;
  while (mant !== 0n && (mant & BIT60) === 0n) {
    mant <<= 1n;
    exp--;
  }
  if (prec >= 0 && prec < 15) [mant, exp] = roundHex(mant, exp, prec);
  let s = `${neg ? '-' : ''}0${fmt}${(mant >> 60n) & 1n}`;
  mant = (mant << 4n) & MASK64;
  if (prec < 0 && mant !== 0n) s += '.';
  else if (prec > 0) s += '.';
  for (let i = 0; prec < 0 ? mant !== 0n : i < prec; i++) {
    s += ((mant >> 60n) & 15n).toString(16);
    mant = (mant << 4n) & MASK64;
  }
  if (fmt === 'X') s = s.toUpperCase();
  return `${s}${fmt === 'X' ? 'P' : 'p'}${hexExponent(exp)}`;
}
