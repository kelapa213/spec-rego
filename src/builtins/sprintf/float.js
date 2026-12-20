// fmt's float64 forms (fmt/format.go fmtFloat, Go 1.26): the sign, the space and plus flags, the sharp flag's decimal
// point and kept zeros, zero padding after the sign. A close port of Go's fmt package: Copyright The Go Authors,
// BSD-3-Clause licence. The digits are strconv's, in ./ftoa.js.

import { formatFloat } from './ftoa.js';

// The sharp flag: a decimal point always, and for %g %G %x (and %v) the trailing zeros up to the precision.
function sharpen(num, verb, prec) {
  let digits = 0;
  if (verb === 'v' || verb === 'g' || verb === 'G' || verb === 'x') digits = prec === -1 ? 6 : prec;
  let tail = '';
  let hasPoint = false;
  let sawNonzero = false;
  for (let i = 1; i < num.length; i++) {
    const c = num[i];
    if (c === '.') hasPoint = true;
    else if (c === 'p' || c === 'P' || ((c === 'e' || c === 'E') && verb !== 'x' && verb !== 'X')) {
      tail = num.slice(i);
      num = num.slice(0, i);
    } else {
      if (c !== '0') sawNonzero = true;
      if (sawNonzero) digits--;
    }
  }
  if (!hasPoint) {
    if (num.length === 2 && num[1] === '0') digits--;
    num += '.';
  }
  if (digits > 0) num += '0'.repeat(digits);
  return num + tail;
}

/** fmt.fmtFloat: `v` in strconv's format `verb` with the default precision `prec`, under the printer's flags. */
export function fmtFloat(p, v, verb, prec) {
  const f = p.f;
  if (f.precPresent) prec = f.prec;
  let num = formatFloat(v, verb, prec);
  if (num[0] !== '-' && num[0] !== '+') num = `+${num}`;
  if (f.space && num[0] === '+' && !f.plus) num = ` ${num.slice(1)}`;
  if (f.sharp && verb !== 'b') num = sharpen(num, verb, prec);
  if (f.plus || num[0] !== '+') {
    if (f.zero && !f.minus && f.widPresent && f.wid > num.length) {
      p.out += num[0];
      p.writePadding(f.wid - num.length);
      p.out += num.slice(1);
    } else p.pad(num);
    return;
  }
  p.pad(num.slice(1));
}
