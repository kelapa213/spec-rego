// The raw formatter of Go's fmt (fmt/format.go, Go 1.26): the flags of one verb, padding to a width and the
// integer, string and character forms. A close port of Go's fmt package: Copyright The Go Authors, BSD-3-Clause
// licence. Widths count runes (code points), as Go's utf8.RuneCountInString does.

import { escapeRune, quoteString, isPrint } from './quote.js';

const MAX_RUNE = 0x10ffff;

function runeCount(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0xd800 || c > 0xdbff) n++;
  }
  return n;
}

/** The character of rune `r` as Go writes it: U+FFFD for a surrogate or a value past U+10FFFF. */
export function runeText(r) {
  if (r < 0 || r > MAX_RUNE || (r >= 0xd800 && r <= 0xdfff)) return String.fromCharCode(0xfffd);
  return String.fromCodePoint(r);
}

export class Fmt {
  constructor() {
    this.out = '';
    this.f = null;
    this.erroring = false;
    this.clearFlags();
  }

  clearFlags() {
    this.f = {
      widPresent: false, precPresent: false, minus: false, plus: false, sharp: false, space: false, zero: false,
      plusV: false, sharpV: false, wid: 0, prec: 0,
    };
  }

  writePadding(n) {
    if (n <= 0) return;
    this.out += (this.f.zero && !this.f.minus ? '0' : ' ').repeat(n);
  }

  /** `s` padded on the left, or on the right with the minus flag, to the width. */
  pad(s) {
    const f = this.f;
    if (!f.widPresent || f.wid === 0) {
      this.out += s;
      return;
    }
    const width = f.wid - runeCount(s);
    if (f.minus) {
      this.out += s;
      this.writePadding(width);
    } else {
      this.writePadding(width);
      this.out += s;
    }
  }

  /** pad with the zero flag off. */
  padSpaces(s) {
    const zero = this.f.zero;
    this.f.zero = false;
    this.pad(s);
    this.f.zero = zero;
  }

  truncate(s) {
    if (!this.f.precPresent) return s;
    let n = this.f.prec;
    let i = 0;
    for (const ch of s) {
      if (--n < 0) return s.slice(0, i);
      i += ch.length;
    }
    return s;
  }

  /** fmtInteger: the magnitude `mag` (a bigint) of a value, negative or not, in `base`. */
  fmtInteger(mag, negative, base, verb, upper) {
    const f = this.f;
    let prec = 0;
    if (f.precPresent) {
      prec = f.prec;
      if (prec === 0 && mag === 0n) {
        const zero = f.zero;
        f.zero = false;
        this.writePadding(f.wid);
        f.zero = zero;
        return;
      }
    } else if (f.zero && !f.minus && f.widPresent) {
      prec = negative || f.plus || f.space ? f.wid - 1 : f.wid;
    }
    let digits = mag.toString(base);
    if (upper) digits = digits.toUpperCase();
    if (digits.length < prec) digits = '0'.repeat(prec - digits.length) + digits;
    if (f.sharp) digits = sharpPrefix(digits, base, upper);
    if (verb === 'O') digits = `0o${digits}`;
    let sign = '';
    if (negative) sign = '-';
    else if (f.plus) sign = '+';
    else if (f.space) sign = ' ';
    this.padSpaces(sign + digits);
  }

  /** fmtUnicode: U+0078, or with the sharp flag U+0078 'x'. `u` is the value as a uint64 (a bigint). */
  fmtUnicode(u) {
    const f = this.f;
    const prec = f.precPresent && f.prec > 4 ? f.prec : 4;
    let s = `U+${u.toString(16).toUpperCase().padStart(prec, '0')}`;
    if (f.sharp && u <= BigInt(MAX_RUNE) && isPrint(Number(u))) s += ` '${String.fromCodePoint(Number(u))}'`;
    this.padSpaces(s);
  }

  /** fmtC: the character of a uint64 (a bigint). */
  fmtC(u) {
    this.pad(runeText(u > BigInt(MAX_RUNE) ? -1 : Number(u)));
  }

  /** fmtQc: a single-quoted Go character literal of a uint64 (a bigint). */
  fmtQc(u) {
    const text = runeText(u > BigInt(MAX_RUNE) ? -1 : Number(u));
    this.pad(`'${escapeRune(text.codePointAt(0), "'", this.f.plus)}'`);
  }

  fmtS(s) {
    this.pad(this.truncate(s));
  }

  /** fmtSbx over a string: the hex of its UTF-8 bytes. */
  fmtSx(s, upper) {
    const f = this.f;
    const bytes = utf8(s);
    let length = bytes.length;
    if (f.precPresent && f.prec < length) length = f.prec;
    let width = 2 * length;
    if (width <= 0) {
      if (f.widPresent) this.writePadding(f.wid);
      return;
    }
    if (f.space) width = (f.sharp ? width * 2 : width) + length - 1;
    else if (f.sharp) width += 2;
    if (f.widPresent && f.wid > width && !f.minus) this.writePadding(f.wid - width);
    this.out += hexBytes(bytes.slice(0, length), f, upper);
    if (f.widPresent && f.wid > width && f.minus) this.writePadding(f.wid - width);
  }

  fmtQ(s) {
    const f = this.f;
    s = this.truncate(s);
    if (f.sharp && canBackquote(s)) this.pad(`\`${s}\``);
    else this.pad(quoteString(s, f.plus));
  }
}

// The bytes as hex pairs: with the sharp flag a 0x before them (before each with the space flag, which spaces them).
function hexBytes(bytes, f, upper) {
  const prefix = upper ? '0X' : '0x';
  let hex = f.sharp ? prefix : '';
  bytes.forEach((byte, i) => {
    if (f.space && i > 0) hex += f.sharp ? ` ${prefix}` : ' ';
    const b = byte.toString(16).padStart(2, '0');
    hex += upper ? b.toUpperCase() : b;
  });
  return hex;
}

function sharpPrefix(digits, base, upper) {
  if (base === 2) return `0b${digits}`;
  if (base === 8) return digits[0] === '0' ? digits : `0${digits}`;
  if (base === 16) return (upper ? '0X' : '0x') + digits;
  return digits;
}

/** strconv.CanBackquote: no control character but tab, no backquote, no DEL, no BOM. */
function canBackquote(s) {
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c === 0xfeff || c === 0x7f || c === 0x60 || (c < 0x20 && c !== 9)) return false;
  }
  return true;
}

/** The UTF-8 bytes of a well-formed string. */
function utf8(s) {
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
