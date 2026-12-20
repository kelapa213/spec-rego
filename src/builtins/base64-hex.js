// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad,
// .decode, hex.encode, .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
// OPA v1.23.0 over Go's encoding/base64 and encoding/hex, probed against the pinned binary:
//
// - Encoding reads the string's UTF-8 bytes (a lone surrogate as U+FFFD, as Go reads a
//   string): base64.encode and base64url.encode pad with '=', base64url.encode_no_pad does
//   not, the alphabets differ only in '+'/'/' against '-'/'_', hex.encode is lower case.
// - base64.decode is Go's StdEncoding: padding is required ("Zg" and "Zm8" fail), '\r' and
//   '\n' are skipped anywhere (even between the two pad bytes), no other whitespace is, and
//   the non-zero trailing bits of a final quantum are accepted ("Zh==" is "f").
//   base64.is_valid is exactly "that decode succeeds", newlines included.
// - base64url.decode first looks at the text's byte length: a text ending in '=' is decoded
//   as it stands, a length of 1 mod 4 fails as "illegal base64url string: <text>", and any
//   other unpadded text is padded to a multiple of 4 and decoded with the URL alphabet
//   (so "Zg" and "Zg==" both read "f", but "ZZ=" fails and a trailing newline after padding
//   makes the length 1 mod 4 and fails as an illegal string).
// - A failed base64 decode reports Go's CorruptInputError, "illegal base64 data at input
//   byte N", N a byte index into the UTF-8 text: the invalid byte itself, a pad byte before
//   two data bytes, the first non-newline byte after a padded quantum, one before a byte
//   that is not the second pad byte, the text's length when that pad byte never comes, and
//   length minus the dangling data bytes of an unfinished final quantum at end of text.
// - hex.decode takes either case; a bad byte reports Go's "encoding/hex: invalid byte:
//   U+XXXX" with the byte quoted when printable (the byte is a UTF-8 byte, so a non-ASCII
//   character reports its first byte), and a final unpaired valid digit reports
//   "encoding/hex: odd length hex string" (an unpaired bad byte reports the byte instead).
// - Decoding yields the bytes as a string the house way: valid UTF-8 as itself, every byte
//   Go's UTF-8 decoder cannot take as one U+FFFD, advancing one byte (so the count of
//   base64.decode("2E84ZuPUd7zfvCZSNEchVpDEIj6PL7JfLpIqyxVG16k=") is 30).
// - Every operand must be a string; a decode failure is an eval_builtin_error in strict
//   mode and undefined otherwise (the evaluator's switch, the builtin always throws).

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';
const PAD = 0x3d;

/** The UTF-8 bytes of `s` (a lone surrogate as U+FFFD, as Go reads a string). */
function utf8Bytes(s) {
  const bytes = [];
  for (let i = 0; i < s.length; i += 1) {
    let cp = s.codePointAt(i);
    if (cp > 0xffff) i += 1;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) {
      bytes.push(cp);
      continue;
    }
    const size = cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    const tail = [];
    for (let k = 1; k < size; k += 1) {
      tail.unshift(0x80 | (cp & 0x3f));
      cp >>= 6;
    }
    bytes.push([0, 0, 0xc0, 0xe0, 0xf0][size] | cp, ...tail);
  }
  return bytes;
}

/**
 * [size, lowest, highest] for a UTF-8 lead byte: the sequence size and the range its second
 * byte must fall in (Go's acceptance table, which refuses overlong forms, surrogates and
 * code points past U+10FFFF), or null for a byte that leads nothing.
 */
function acceptOf(b) {
  if (b >= 0xc2 && b <= 0xdf) return [2, 0x80, 0xbf];
  if (b === 0xe0) return [3, 0xa0, 0xbf];
  if (b >= 0xe1 && b <= 0xec) return [3, 0x80, 0xbf];
  if (b === 0xed) return [3, 0x80, 0x9f];
  if (b >= 0xee && b <= 0xef) return [3, 0x80, 0xbf];
  if (b === 0xf0) return [4, 0x90, 0xbf];
  if (b >= 0xf1 && b <= 0xf3) return [4, 0x80, 0xbf];
  if (b === 0xf4) return [4, 0x80, 0x8f];
  return null;
}

/** The code point of the valid UTF-8 sequence of `size` bytes at `bytes[i]`, or -1. */
function sequenceAt(bytes, i, size, lo, hi) {
  if (i + size > bytes.length) return -1;
  const second = bytes[i + 1];
  if (second < lo || second > hi) return -1;
  let cp = bytes[i] & (0x7f >> size);
  cp = (cp << 6) | (second & 0x3f);
  for (let k = 2; k < size; k += 1) {
    const b = bytes[i + k];
    if (b < 0x80 || b > 0xbf) return -1;
    cp = (cp << 6) | (b & 0x3f);
  }
  return cp;
}

/** `bytes` as a string: valid UTF-8 as itself, each undecodable byte one U+FFFD. */
function stringOfBytes(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      out += String.fromCodePoint(b);
      i += 1;
      continue;
    }
    const accept = acceptOf(b);
    const cp = accept === null ? -1 : sequenceAt(bytes, i, accept[0], accept[1], accept[2]);
    if (cp < 0) {
      out += '\ufffd';
      i += 1;
    } else {
      out += String.fromCodePoint(cp);
      i += accept[0];
    }
  }
  return out;
}

/** `bytes` in base64 over `alphabet`, padded with '=' unless `pad` is false. */
function encodeBase64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const rest = bytes.length - i;
    const n = (bytes[i] << 16) | ((rest > 1 ? bytes[i + 1] : 0) << 8) | (rest > 2 ? bytes[i + 2] : 0);
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63];
    out += rest > 1 ? alphabet[(n >> 6) & 63] : pad ? '=' : '';
    out += rest > 2 ? alphabet[n & 63] : pad ? '=' : '';
  }
  return out;
}

/** The value of each byte in `alphabet`, -1 for a byte outside it. */
function valuesOf(alphabet) {
  const values = new Array(256).fill(-1);
  for (let i = 0; i < alphabet.length; i += 1) values[alphabet.charCodeAt(i)] = i;
  return values;
}

/** The bytes a finished quantum `vals` (2, 3 or 4 values) stands for, appended to `out`. */
function emitQuantum(out, vals) {
  out.push((vals[0] << 2) | (vals[1] >> 4));
  if (vals.length > 2) out.push(((vals[1] & 15) << 4) | (vals[2] >> 2));
  if (vals.length > 3) out.push(((vals[2] & 3) << 6) | vals[3]);
}

/**
 * Go's padded base64 decode of `bytes` over `alphabet`: {bytes} on success, {at} with the
 * CorruptInputError byte index on failure. '\r' and '\n' are skipped anywhere; a padded
 * quantum must be the last thing but for newlines.
 */
function decodeBase64(bytes, alphabet) {
  const values = valuesOf(alphabet);
  const out = [];
  let vals = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === 0x0d || b === 0x0a) {
      i += 1;
      continue;
    }
    if (b === PAD) return finishPadded(bytes, out, vals, i);
    const v = values[b];
    if (v < 0) return { at: i };
    vals.push(v);
    i += 1;
    if (vals.length === 4) {
      emitQuantum(out, vals);
      vals = [];
    }
  }
  return vals.length === 0 ? { bytes: out } : { at: bytes.length - vals.length };
}

/**
 * The decode from a pad byte at `i` with `vals` data bytes before it in its quantum: two
 * data bytes need a second pad byte (newlines may intervene), three are complete at once,
 * fewer is corrupt at the pad. After the quantum only newlines may follow.
 */
function finishPadded(bytes, out, vals, i) {
  if (vals.length < 2) return { at: i };
  let next = i + 1;
  if (vals.length === 2) {
    while (next < bytes.length && (bytes[next] === 0x0d || bytes[next] === 0x0a)) next += 1;
    if (next >= bytes.length) return { at: bytes.length };
    if (bytes[next] !== PAD) return { at: next - 1 };
    next += 1;
  }
  emitQuantum(out, vals);
  while (next < bytes.length && (bytes[next] === 0x0d || bytes[next] === 0x0a)) next += 1;
  return next < bytes.length ? { at: next } : { bytes: out };
}

/**
 * OPA's base64url decode of the text `bytes`: {bytes}, {at} as decodeBase64, or
 * {illegal: true} for a length of 1 mod 4 with no trailing pad byte.
 */
function decodeBase64Url(bytes) {
  if (bytes.length > 0 && bytes[bytes.length - 1] === PAD) return decodeBase64(bytes, URL);
  const rem = bytes.length % 4;
  if (rem === 1) return { illegal: true };
  const padded = rem === 0 ? bytes : [...bytes, ...new Array(4 - rem).fill(PAD)];
  return decodeBase64(padded, URL);
}

/** The string operand of `name`, or its operand type error. */
function textOf(name, value) {
  return operandOf(name, 1, value, 'string');
}

/** A base64 encode builtin over `alphabet`, padded unless `pad` is false. */
function encoder(name, alphabet, pad) {
  return ([value]) => encodeBase64(utf8Bytes(textOf(name, value)), alphabet, pad);
}

/** A base64 decode builtin: `decode` of the text's bytes, Go's error in OPA's words. */
function decoder(name, decode) {
  return ([value]) => {
    const text = textOf(name, value);
    const got = decode(utf8Bytes(text));
    if (got.bytes !== undefined) return stringOfBytes(got.bytes);
    if (got.illegal) throw builtinError(name, `illegal base64url string: ${text}`);
    throw builtinError(name, `illegal base64 data at input byte ${got.at}`);
  };
}

/** The value of a hex digit byte, either case, or -1. */
function hexValue(b) {
  if (b >= 0x30 && b <= 0x39) return b - 0x30;
  if (b >= 0x61 && b <= 0x66) return b - 0x57;
  if (b >= 0x41 && b <= 0x46) return b - 0x37;
  return -1;
}

/** Go's invalid-byte message for the hex byte `b`: quoted when the byte is printable. */
function invalidHexByte(b) {
  const head = `encoding/hex: invalid byte: U+${b.toString(16).toUpperCase().padStart(4, '0')}`;
  if (b === 0x27) return `${head} '''`;
  if (b === 0x5c) return `${head} '\\'`;
  const printable = (b >= 0x20 && b <= 0x7e) || b >= 0xc2;
  return printable ? `${head} '${String.fromCodePoint(b)}'` : head;
}

/** Go's hex decode of `bytes`: {bytes}, or {message} with Go's error text. */
function decodeHex(bytes) {
  const out = [];
  let i = 0;
  while (i + 1 < bytes.length) {
    const hi = hexValue(bytes[i]);
    if (hi < 0) return { message: invalidHexByte(bytes[i]) };
    const lo = hexValue(bytes[i + 1]);
    if (lo < 0) return { message: invalidHexByte(bytes[i + 1]) };
    out.push((hi << 4) | lo);
    i += 2;
  }
  if (i < bytes.length) {
    if (hexValue(bytes[i]) < 0) return { message: invalidHexByte(bytes[i]) };
    return { message: 'encoding/hex: odd length hex string' };
  }
  return { bytes: out };
}

defineBuiltin('base64.encode', { fn: encoder('base64.encode', STD, true) });
defineBuiltin('base64.decode', { fn: decoder('base64.decode', (bytes) => decodeBase64(bytes, STD)) });
defineBuiltin('base64.is_valid', {
  fn: ([value]) => decodeBase64(utf8Bytes(textOf('base64.is_valid', value)), STD).bytes !== undefined,
});
defineBuiltin('base64url.encode', { fn: encoder('base64url.encode', URL, true) });
defineBuiltin('base64url.encode_no_pad', { fn: encoder('base64url.encode_no_pad', URL, false) });
defineBuiltin('base64url.decode', { fn: decoder('base64url.decode', decodeBase64Url) });
defineBuiltin('hex.encode', {
  fn: ([value]) => utf8Bytes(textOf('hex.encode', value)).map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});
defineBuiltin('hex.decode', {
  fn: ([value]) => {
    const got = decodeHex(utf8Bytes(textOf('hex.decode', value)));
    if (got.bytes === undefined) throw builtinError('hex.decode', got.message);
    return stringOfBytes(got.bytes);
  },
});

/** The bytes of the base64url `text`, padded or not, as a Uint8Array, or null. */
export function base64UrlDecode(text) {
  if (typeof text !== 'string') return null;
  const got = decodeBase64Url(utf8Bytes(text));
  return got.bytes === undefined ? null : Uint8Array.from(got.bytes);
}
