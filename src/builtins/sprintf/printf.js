// Go's fmt.Sprintf (fmt/print.go doPrintf, Go 1.26) over the Go values OPA's sprintf builds. A close port of Go's
// fmt package: Copyright The Go Authors, BSD-3-Clause licence.
//
// The printer reads the format as Go does, byte by byte (every byte it acts on is ASCII, so UTF-16 units read the
// same): flags, an argument index [n], a width (digits or *), a precision (.digits or .*), the verb (one rune).
// It writes Go's error forms: %!v(BADINDEX), %!v(MISSING), %!(NOVERB), %!(BADWIDTH), %!(BADPREC), %!v(type=value) and
// %!(EXTRA type=value, ...).

import { Fmt } from './fmt.js';
import { goTypeName, printArg } from './verbs.js';

const MAX_NUM = 1e6;
const tooLarge = (x) => x > MAX_NUM || x < -MAX_NUM;
const isDigit = (c) => c >= '0' && c <= '9';

/** Go's parsenum: [num, isnum, newi] of the digits of s from start (num 0 and newi `end` past 1e6). */
function parsenum(s, start, end) {
  if (start >= end) return [0, false, end];
  let num = 0;
  let isnum = false;
  let i = start;
  for (; i < end && isDigit(s[i]); i++) {
    if (tooLarge(num)) return [0, false, end];
    num = num * 10 + (s.charCodeAt(i) - 48);
    isnum = true;
  }
  return [num, isnum, i];
}

/** Go's parseArgNumber of s, which starts with '[': [index, consumed, ok]. */
function parseArgNumber(s) {
  if (s.length < 3) return [0, 1, false];
  for (let i = 1; i < s.length; i++) {
    if (s[i] === ']') {
      const [width, ok, newi] = parsenum(s, 1, i);
      if (!ok || newi !== i) return [0, i + 1, false];
      return [width - 1, i + 1, true];
    }
  }
  return [0, 1, false];
}

/** Go's intFromArg: [num, isInt, newArgNum] for a * width or precision. */
function intFromArg(args, argNum) {
  if (argNum >= args.length) return [0, false, argNum];
  const a = args[argNum];
  let num = 0;
  let isInt = false;
  if (a.kind === 'int') {
    num = Number(a.v);
    isInt = true;
  }
  if (tooLarge(num)) return [0, false, argNum + 1];
  return [num, isInt, argNum + 1];
}

class Printer extends Fmt {
  constructor(format, args) {
    super();
    this.format = format;
    this.args = args;
    this.argNum = 0;
    this.reordered = false;
    this.goodArgNum = true;
  }

  /** Go's argNumber: the argument a [n] at i names, [i past it, afterIndex]. */
  argNumberAt(i) {
    const s = this.format;
    if (s.length <= i || s[i] !== '[') return [i, false];
    this.reordered = true;
    const [index, wid, ok] = parseArgNumber(s.slice(i));
    if (ok && index >= 0 && index < this.args.length) {
      this.argNum = index;
      return [i + wid, true];
    }
    this.goodArgNum = false;
    return [i + wid, ok];
  }

  // Flags, then the fast path of a lower-case verb with nothing else: [i, done].
  readFlags(i) {
    const s = this.format;
    const f = this.f;
    for (; i < s.length; i++) {
      const c = s[i];
      if (c === '#') f.sharp = true;
      else if (c === '0') f.zero = true;
      else if (c === '+') f.plus = true;
      else if (c === '-') f.minus = true;
      else if (c === ' ') f.space = true;
      else if (c >= 'a' && c <= 'z' && this.argNum < this.args.length) {
        if (c === 'v' || c === 'w') this.goSyntaxFlags();
        printArg(this, this.args[this.argNum], c);
        this.argNum++;
        return [i + 1, true];
      } else return [i, false];
    }
    return [i, false];
  }

  goSyntaxFlags() {
    const f = this.f;
    f.sharpV = f.sharp;
    f.sharp = false;
    f.plusV = f.plus;
    f.plus = false;
  }

  readWidth(i, afterIndex) {
    const f = this.f;
    if (this.format[i] === '*') {
      [f.wid, f.widPresent, this.argNum] = intFromArg(this.args, this.argNum);
      if (!f.widPresent) this.out += '%!(BADWIDTH)';
      if (f.wid < 0) {
        f.wid = -f.wid;
        f.minus = true;
        f.zero = false;
      }
      return [i + 1, false];
    }
    let next;
    [f.wid, f.widPresent, next] = parsenum(this.format, i, this.format.length);
    if (afterIndex && f.widPresent) this.goodArgNum = false;
    return [next, afterIndex];
  }

  readPrecision(i, afterIndex) {
    const f = this.f;
    if (!(i + 1 < this.format.length && this.format[i] === '.')) return [i, afterIndex];
    i++;
    if (afterIndex) this.goodArgNum = false;
    [i, afterIndex] = this.argNumberAt(i);
    if (this.format[i] === '*') {
      [f.prec, f.precPresent, this.argNum] = intFromArg(this.args, this.argNum);
      if (f.prec < 0) {
        f.prec = 0;
        f.precPresent = false;
      }
      if (!f.precPresent) this.out += '%!(BADPREC)';
      return [i + 1, false];
    }
    [f.prec, f.precPresent, i] = parsenum(this.format, i, this.format.length);
    if (!f.precPresent) {
      f.prec = 0;
      f.precPresent = true;
    }
    return [i, afterIndex];
  }

  // One verb after its '%': the index of what follows it, or -1 when the format ends without a verb.
  directive(i) {
    let done;
    [i, done] = this.readFlags(i);
    if (done) return i;
    let afterIndex;
    [i, afterIndex] = this.argNumberAt(i);
    [i, afterIndex] = this.readWidth(i, afterIndex);
    [i, afterIndex] = this.readPrecision(i, afterIndex);
    if (!afterIndex) [i] = this.argNumberAt(i);
    if (i >= this.format.length) {
      this.out += '%!(NOVERB)';
      return -1;
    }
    const verb = String.fromCodePoint(this.format.codePointAt(i));
    this.verb(verb);
    return i + verb.length;
  }

  verb(verb) {
    if (verb === '%') this.out += '%';
    else if (!this.goodArgNum) this.out += `%!${verb}(BADINDEX)`;
    else if (this.argNum >= this.args.length) this.out += `%!${verb}(MISSING)`;
    else {
      if (verb === 'v' || verb === 'w') this.goSyntaxFlags();
      printArg(this, this.args[this.argNum], verb);
      this.argNum++;
    }
  }

  run() {
    const s = this.format;
    let i = 0;
    while (i < s.length) {
      this.goodArgNum = true;
      const pct = s.indexOf('%', i);
      const stop = pct < 0 ? s.length : pct;
      this.out += s.slice(i, stop);
      if (stop >= s.length) break;
      this.clearFlags();
      i = this.directive(stop + 1);
      if (i < 0) break;
    }
    if (!this.reordered && this.argNum < this.args.length) this.extra();
  }

  extra() {
    this.clearFlags();
    this.out += '%!(EXTRA ';
    this.args.slice(this.argNum).forEach((arg, k) => {
      if (k > 0) this.out += ', ';
      this.out += `${goTypeName(arg)}=`;
      printArg(this, arg, 'v');
    });
    this.out += ')';
  }
}

/** fmt.Sprintf(format, args...): args as numberArg/goArg in ../sprintf.js build them. */
export function goSprintf(format, args) {
  const p = new Printer(format, args);
  p.run();
  return p.out;
}
