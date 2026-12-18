// L061-sprintf: Go's integer and string formatting as fmt drives it: %b %c %d %o %O %q %s %U
// %v %x %X over an int64, a big integer and a string, with the flags, width and precision of
// the directive. Padding counts runes, as Go's does; %x of a string reads its UTF-8 bytes.

import { quote } from '../../core/text.js';

const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const SHORT = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' };

export const runesOf = (s) => [...s];
export const runeLen = (s) => [...s].length;

/** Whether Go's strconv.IsPrint holds of the code point `cp` (the core quote's printable test). */
export function isPrint(cp) {
  if (cp === 0x20) return true;
  if (cp < 0x20 || cp === 0x7f) return false;
  return PRINTABLE.test(String.fromCodePoint(cp));
}

/** `s` padded to the directive's width: spaces, or zeros on the left when the zero flag stands. */
export function pad(s, state) {
  if (!state.widPresent) return s;
  const missing = state.wid - runeLen(s);
  if (missing <= 0) return s;
  if (state.minus) return s + ' '.repeat(missing);
  return (state.zero ? '0' : ' ').repeat(missing) + s;
}

/** A signed body padded: zeros go between the sign/prefix and the digits, spaces before all. */
export function padSigned(sign, prefix, body, state, zeroPad) {
  const whole = sign + prefix + body;
  if (!state.widPresent) return whole;
  const missing = state.wid - runeLen(whole);
  if (missing <= 0) return whole;
  if (state.minus) return whole + ' '.repeat(missing);
  if (state.zero && zeroPad) return sign + prefix + '0'.repeat(missing + runeLen(prefix)) + body;
  return ' '.repeat(missing) + whole;
}

const signOf = (negative, state) => (negative ? '-' : state.plus ? '+' : state.space ? ' ' : '');

/** The digits of |value| in the verb's base, with precision as a minimum digit count. */
function intDigits(value, verb, state) {
  const base = verb === 'b' ? 2 : verb === 'o' || verb === 'O' ? 8 : verb === 'x' || verb === 'X' ? 16 : 10;
  let digits = (value < 0n ? -value : value).toString(base);
  if (verb === 'X') digits = digits.toUpperCase();
  if (state.precPresent) {
    if (state.prec === 0 && value === 0n) digits = '';
    else digits = digits.padStart(state.prec, '0');
  }
  return digits;
}

function intPrefix(verb, digits, state) {
  if (verb === 'O') return '0o';
  if (!state.sharp) return '';
  if (verb === 'b') return '0b';
  if (verb === 'x') return digits === '' ? '' : '0x';
  if (verb === 'X') return digits === '' ? '' : '0X';
  if (verb === 'o') return digits === '' || digits.startsWith('0') ? '' : '0';
  return '';
}

/** %b %d %o %O %x %X (and %v, which is %d) of an integer; `big` is a *big.Int, whose %v keeps the plus. */
export function formatInt(value, verb, state, big) {
  const effective = verb === 'v' ? 'd' : verb;
  const digits = intDigits(value, effective, state);
  const prefix = intPrefix(effective, digits, state);
  const signState = verb === 'v' && !big ? { ...state, plus: false } : state;
  const zeroPad = !state.precPresent;
  return padSigned(signOf(value < 0n, signState), prefix, digits, state, zeroPad);
}

/** The character of code point `cp`, or U+FFFD outside the Unicode range, as Go's %c writes it. */
export function runeChar(cp) {
  if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '\uFFFD';
  return String.fromCodePoint(cp);
}

/** Go's strconv.QuoteRune: the code point in single quotes, escaped as Go escapes it. */
export function quoteRune(cp, asciiOnly) {
  if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return "'\uFFFD'";
  if (cp === 0x27) return "'\\''";
  if (SHORT[cp] !== undefined) return `'${SHORT[cp]}'`;
  if (isPrint(cp) && !(asciiOnly && cp >= 0x80)) return `'${String.fromCodePoint(cp)}'`;
  if (cp < 0x80) return `'\\x${cp.toString(16).padStart(2, '0')}'`;
  if (cp > 0xffff) return `'\\U${cp.toString(16).padStart(8, '0')}'`;
  return `'\\u${cp.toString(16).padStart(4, '0')}'`;
}

/** %U of an int64: U+XXXX of its unsigned value, %#U adding the quoted character when printable. */
export function formatUnicode(value, state) {
  const unsigned = value < 0n ? value + 2n ** 64n : value;
  let body = `U+${unsigned.toString(16).toUpperCase().padStart(4, '0')}`;
  if (state.sharp && value >= 0n && value <= 0x10ffffn && isPrint(Number(value))) {
    body += ` ${quoteRune(Number(value), false)}`;
  }
  return pad(body, state);
}

const truncateRunes = (s, state) => (state.precPresent ? runesOf(s).slice(0, state.prec).join('') : s);

/** Go's strconv.QuoteToASCII: the core quote, with every non-ASCII character escaped. */
function quoteASCII(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out += quote(ch).slice(1, -1);
    else if (cp > 0xffff) out += `\\U${cp.toString(16).padStart(8, '0')}`;
    else out += `\\u${cp.toString(16).padStart(4, '0')}`;
  }
  return `${out}"`;
}

/** Whether Go's %#q can write `s` as a raw backquoted string. */
function canRaw(s) {
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (ch === '`' || ch === '\r') return false;
    if (cp !== 0x09 && !isPrint(cp)) return false;
  }
  return true;
}

/** %q of a string: double-quoted, %+q ASCII-only, %#q backquoted when the string allows it. */
export function quoteString(s, state) {
  const cut = truncateRunes(s, state);
  if (state.sharp && canRaw(cut)) return pad(`\`${cut}\``, state);
  return pad(state.plus ? quoteASCII(cut) : quote(cut), state);
}

/** %s and %v of a string (%#v quotes it); precision truncates runes. */
export function formatString(s, verb, state) {
  if (verb === 'v' && state.sharp) return quoteString(s, { ...state, sharp: false });
  return pad(truncateRunes(s, state), state);
}

/** The UTF-8 bytes of `s` (a lone surrogate as U+FFFD, as Go reads a string). */
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

/** %x/%X of a string: its UTF-8 bytes in hex, precision counting bytes, the space flag separating them. */
export function formatStringHex(s, verb, state) {
  let bytes = utf8Bytes(s);
  if (state.precPresent) bytes = bytes.slice(0, state.prec);
  const parts = bytes.map((b) => b.toString(16).padStart(2, '0'));
  let body = state.space ? parts.join(' ') : parts.join('');
  if (verb === 'X') body = body.toUpperCase();
  const prefix = state.sharp && body !== '' ? (verb === 'X' ? '0X' : '0x') : '';
  return pad(prefix + body, state);
}
