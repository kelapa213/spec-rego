// L072-uri byte layer: Go byte strings (one code unit per UTF-8 byte), Go quoting, percent-escapes.

// A failure of the parse itself, carrying Go's message (without the quoting
// of the URL, which the caller adds).
export class UriError extends Error {}

export const fail = (message) => {
  throw new UriError(message);
};

// `s` as a byte string: one code unit per UTF-8 byte (a lone surrogate as
// U+FFFD, as Go reads it), so every slice below is a byte slice.
export function toBytes(s) {
  let out = '';
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out += String.fromCharCode(cp);
    else if (cp < 0x800) out += String.fromCharCode(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out += String.fromCharCode(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out += String.fromCharCode(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return out;
}

// The rune at byte `i` of byte string `s` as [codePoint, size], Go's
// utf8.DecodeRuneInString: [-1, 1] for a byte it cannot take.
function decodeRune(s, i) {
  const b = s.charCodeAt(i);
  if (b < 0x80) return [b, 1];
  let size;
  let cp;
  let lo = 0x80;
  let hi = 0xbf;
  if (b >= 0xc2 && b <= 0xdf) { size = 2; cp = b & 0x1f; }
  else if (b >= 0xe0 && b <= 0xef) { size = 3; cp = b & 0x0f; if (b === 0xe0) lo = 0xa0; if (b === 0xed) hi = 0x9f; }
  else if (b >= 0xf0 && b <= 0xf4) { size = 4; cp = b & 0x07; if (b === 0xf0) lo = 0x90; if (b === 0xf4) hi = 0x8f; }
  else return [-1, 1];
  if (i + size > s.length) return [-1, 1];
  const b1 = s.charCodeAt(i + 1);
  if (b1 < lo || b1 > hi) return [-1, 1];
  for (let j = 1; j < size; j += 1) {
    const bj = s.charCodeAt(i + j);
    if ((bj & 0xc0) !== 0x80) return [-1, 1];
    cp = (cp << 6) | (bj & 0x3f);
  }
  return [cp, size];
}

// Byte string `s` as a JS string, each undecodable byte one U+FFFD.
export function fromBytes(s) {
  let out = '';
  for (let i = 0; i < s.length;) {
    const [cp, size] = decodeRune(s, i);
    out += cp < 0 ? '\ufffd' : String.fromCodePoint(cp);
    i += size;
  }
  return out;
}

const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const SHORT = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' };
const hex2 = (n) => n.toString(16).padStart(2, '0');

// Byte string `s` in double quotes as Go's strconv.Quote (%q) writes it.
export function quoteBytes(s) {
  let out = '"';
  for (let i = 0; i < s.length;) {
    const [cp, size] = decodeRune(s, i);
    if (cp < 0) out += `\\x${hex2(s.charCodeAt(i))}`;
    else if (SHORT[cp] !== undefined) out += SHORT[cp];
    else if (cp === 0x20 || (cp > 0x20 && cp < 0x7f)) out += String.fromCodePoint(cp);
    else if (cp < 0x80) out += `\\x${hex2(cp)}`;
    else if (PRINTABLE.test(String.fromCodePoint(cp))) out += String.fromCodePoint(cp);
    else out += cp > 0xffff ? `\\U${cp.toString(16).padStart(8, '0')}` : `\\u${cp.toString(16).padStart(4, '0')}`;
    i += size;
  }
  return `${out}"`;
}

export const isHex = (c) => (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
const unhex = (c) => (c <= '9' ? c.charCodeAt(0) - 48 : (c.charCodeAt(0) | 32) - 87);

// The byte a %XX escape at `i` of `s` decodes to; a malformed escape, or one
// the mode refuses, is Go's EscapeError. Modes: 'any' (path, fragment,
// userinfo), 'host' (only %25 and bytes >= 0x80), 'zone' (only the bytes a
// zone may hold escaped: space and the host-name characters plus % [ ]).
function escapeByte(s, i, mode) {
  if (i + 2 >= s.length || !isHex(s[i + 1]) || !isHex(s[i + 2])) {
    fail(`invalid URL escape ${quoteBytes(s.slice(i, i + 3))}`);
  }
  const v = unhex(s[i + 1]) * 16 + unhex(s[i + 2]);
  const zoneOk = v === 0x20 || v === 0x25 || v === 0x5b || v === 0x5d
    || (v > 0x20 && v < 0x7f && !'#/?@\\^`{|}'.includes(String.fromCharCode(v)));
  if ((mode === 'host' && v < 0x80 && v !== 0x25) || (mode === 'zone' && !zoneOk)) {
    fail(`invalid URL escape ${quoteBytes(s.slice(i, i + 3))}`);
  }
  return v;
}

// `s` percent-decoded under `mode`, as a byte string.
export function unescape(s, mode) {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '%') {
      out += String.fromCharCode(escapeByte(s, i, mode));
      i += 2;
    } else out += s[i];
  }
  return out;
}

// A host (or zone) text percent-decoded under `mode`, refusing Go's invalid
// host characters in scan order against bad escapes.
export function unescapeHost(s, mode) {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c === '%') {
      out += String.fromCharCode(escapeByte(s, i, mode));
      i += 2;
    } else if (' \\^`{|}'.includes(c)) fail(`invalid character ${quoteBytes(c)} in host name`);
    else out += c;
  }
  return out;
}

// Go's escape(path, encodePath): alphanumerics and -_.~$&+,/:;=@ stand, every
// other byte is %XX with upper-case hex.
export function escapePath(s) {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    const ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || '-_.~$&+,/:;=@'.includes(c);
    out += ok ? c : `%${hex2(s.charCodeAt(i)).toUpperCase()}`;
  }
  return out;
}

