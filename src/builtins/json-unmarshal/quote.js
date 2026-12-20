// How Go's encoding/json (the json/v2 engine of Go 1.27, BSD-3-Clause, as OPA v1.23.0 is built) names a bad piece of
// JSON text in its messages: one character as strconv.QuoteRune writes it ('x', '\n', '\''), and a bad escape
// sequence (raw bytes of the text, which may end in the middle of a character) in backquotes, or Go-quoted when it
// holds a backquote, a space, a character that is not printable or a byte that is not UTF-8.

import { quote } from '../../core/text.js';

const SPACES = new Set([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000]);

const isSpace = (cp) => SPACES.has(cp) || (cp >= 0x2000 && cp <= 0x200a);

/** The character `ch` between single quotes, escaped as Go's strconv.QuoteRune escapes it. */
export function quoteRune(ch) {
  if (ch === "'") return "'\\''";
  if (ch === '"') return `'"'`;
  return `'${quote(ch).slice(1, -1)}'`;
}

/** The character of `text` at `i` (a whole code point), quoted by quoteRune. */
export const quoteRuneAt = (text, i) => quoteRune(String.fromCodePoint(text.codePointAt(i)));

// Whether Go's unicode.IsPrint holds: core/text.js quote() writes exactly the printable characters as themselves.
const isPrint = (ch) => ch === '"' || ch === '\\' || quote(ch) === `"${ch}"`;

/** The UTF-8 bytes of the character `ch`. */
function bytesOf(ch) {
  if (ch < '\x80') return [ch.charCodeAt(0)];
  try {
    return encodeURIComponent(ch).slice(1).split('%').map((h) => parseInt(h, 16));
  } catch {
    return [0xef, 0xbf, 0xbd];
  }
}

/**
 * The first `count` bytes of the UTF-8 of `text` from index `i`, as {chars, rest, length}: the whole characters that
 * fit, then the leading bytes of a character cut short.
 */
export function bytePrefix(text, i, count) {
  const chars = [];
  let length = 0;
  for (let j = i; j < text.length && length < count; ) {
    const ch = String.fromCodePoint(text.codePointAt(j));
    const b = bytesOf(ch);
    if (length + b.length > count) return { chars, rest: b.slice(0, count - length), length: count };
    chars.push(ch);
    length += b.length;
    j += ch.length;
  }
  return { chars, rest: [], length };
}

/** The ASCII text of a byte prefix whose bytes are all ASCII, else null. */
export function asciiOf(prefix) {
  if (prefix.rest.length > 0 || prefix.chars.some((ch) => ch >= '\x80')) return null;
  return prefix.chars.join('');
}

const hex2 = (b) => b.toString(16).padStart(2, '0');

/** A byte prefix as Go's InvalidTextError writes the text it names. */
export function textOfPrefix(prefix) {
  const needEscape = prefix.rest.length > 0 || prefix.chars.some((ch) => {
    const cp = ch.codePointAt(0);
    return ch === '`' || cp === 0xfffd || isSpace(cp) || !isPrint(ch);
  });
  if (!needEscape) return `\`${prefix.chars.join('')}\``;
  const body = prefix.chars.map((ch) => quote(ch).slice(1, -1)).join('');
  return `"${body}${prefix.rest.map((b) => `\\x${hex2(b)}`).join('')}"`;
}
