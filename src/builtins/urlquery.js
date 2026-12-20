// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url).
// Its row is in DESIGN.md "Leaves". OPA v1.23.0 over url.QueryEscape, url.QueryUnescape,
// url.Values.Encode and url.ParseQuery, probed against the pinned binary:
//
// - encode is QueryEscape over the string's UTF-8 bytes (a lone surrogate as U+FFFD, as Go
//   reads a string): letters, digits and -_.~ stand, a space is +, every other byte is %XX
//   with upper-case hex. decode is QueryUnescape: + is a space, %XX (either hex case) is a
//   byte, and the bytes read back as a string the house way (valid UTF-8 as itself, each
//   undecodable byte one U+FFFD, advancing one byte). A bad escape fails with Go's
//   EscapeError, invalid URL escape "<the % and up to two bytes after it, Go-quoted>": the
//   quoted slice is bytes, so "%" before a three-byte character quotes its first two bytes
//   as \xNN each, while a whole two-byte character stands as itself.
// - encode_object first keys the object as a Go map does (a string key as itself, any other
//   key as its json.marshal text, so 1 and "1" are one key and a set key is "[...]"): of two
//   entries with one such key the later in compare() order stands, and only the standing
//   values are checked. A standing value is a string, an array of strings (its order kept)
//   or a set of strings (compare() order); anything else is the eval_type_error "operand 1
//   values must be string, array[string], or set[string]". The pairs are then
//   Values.Encode: keys in byte order, each key=value QueryEscaped, joined by &, and a key
//   with an empty array or set value contributes no pair.
// - decode_object is ParseQuery: parts split on &, empty parts skipped, a part without =
//   has an empty value, the first = splits key from value, both sides QueryUnescaped, and
//   repeated keys collect their values in order into an array. A part holding a raw ; is
//   refused (a %3B is not): that error, "invalid semicolon separator in query", stands over
//   any bad escape anywhere in the query, before or after it; with no semicolon the first
//   bad escape, key before value and part before part, is the error.
// - encode, decode and decode_object take a string operand, encode_object an object; a
//   failure is an error in strict mode and undefined otherwise (the evaluator's switch,
//   the builtin always throws).

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { builtinOf, defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { arrayOf, compareStrings, isArray, isSet, objectOf } from '../core/value.js';

const HEX = '0123456789ABCDEF';

/** The UTF-8 bytes of `s` (a lone surrogate as U+FFFD, as Go reads a string). */
function bytesOf(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return out;
}

/**
 * The [code point, size] of the valid UTF-8 sequence at `bytes[i]`, or null: Go's decoder,
 * refusing overlong forms, surrogates and code points past U+10FFFF.
 */
function runeAt(bytes, i) {
  const lead = bytes[i];
  if (lead < 0x80) return [lead, 1];
  let size;
  let cp;
  let least;
  if (lead >= 0xc2 && lead <= 0xdf) [size, cp, least] = [2, lead & 0x1f, 0x80];
  else if (lead >= 0xe0 && lead <= 0xef) [size, cp, least] = [3, lead & 0x0f, 0x800];
  else if (lead >= 0xf0 && lead <= 0xf4) [size, cp, least] = [4, lead & 0x07, 0x10000];
  else return null;
  if (i + size > bytes.length) return null;
  for (let k = 1; k < size; k += 1) {
    const b = bytes[i + k];
    if (b < 0x80 || b > 0xbf) return null;
    cp = (cp << 6) | (b & 0x3f);
  }
  if (cp < least || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
  return [cp, size];
}

/** `bytes` as a string: valid UTF-8 as itself, each undecodable byte one U+FFFD. */
function stringOfBytes(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const rune = runeAt(bytes, i);
    if (rune === null) {
      out += '\ufffd';
      i += 1;
    } else {
      out += String.fromCodePoint(rune[0]);
      i += rune[1];
    }
  }
  return out;
}

/** Go's strconv.Quote of a byte string: an undecodable byte as \xNN, a rune as quote() has it. */
function quoteBytes(bytes) {
  let out = '"';
  for (let i = 0; i < bytes.length;) {
    const rune = runeAt(bytes, i);
    if (rune === null) {
      out += `\\x${bytes[i].toString(16).padStart(2, '0')}`;
      i += 1;
    } else {
      out += quote(String.fromCodePoint(rune[0])).slice(1, -1);
      i += rune[1];
    }
  }
  return `${out}"`;
}

/** Whether byte `b` stands unescaped in QueryEscape: a letter, a digit, or one of -_.~ */
function stands(b) {
  return (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || (b >= 0x30 && b <= 0x39)
    || b === 0x2d || b === 0x5f || b === 0x2e || b === 0x7e;
}

/** Go's url.QueryEscape of `s`. */
function queryEscape(s) {
  let out = '';
  for (const b of bytesOf(s)) {
    if (stands(b)) out += String.fromCodePoint(b);
    else if (b === 0x20) out += '+';
    else out += `%${HEX[b >> 4]}${HEX[b & 15]}`;
  }
  return out;
}

/** The value of hex digit byte `b`, either case, or -1. */
function hexValue(b) {
  return '0123456789abcdef'.indexOf(String.fromCodePoint(b).toLowerCase());
}

/**
 * Go's url.QueryUnescape of `s`: {text} on success, or {escape} holding the bytes of the
 * bad escape (the % and up to two bytes after it) on failure.
 */
function queryUnescape(s) {
  const bytes = bytesOf(s);
  const out = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b === 0x2b) {
      out.push(0x20);
      continue;
    }
    if (b !== 0x25) {
      out.push(b);
      continue;
    }
    const hi = i + 1 < bytes.length ? hexValue(bytes[i + 1]) : -1;
    const lo = i + 2 < bytes.length ? hexValue(bytes[i + 2]) : -1;
    if (hi < 0 || lo < 0) return { escape: bytes.slice(i, i + 3) };
    out.push((hi << 4) | lo);
    i += 2;
  }
  return { text: stringOfBytes(out) };
}

/** The eval_builtin_error of a bad escape `bytes` under builtin `name`. */
function escapeError(name, bytes) {
  return builtinError(name, `invalid URL escape ${quoteBytes(bytes)}`);
}

/** The string operand of `name`, or its operand type error. */
function textOperand(name, value) {
  return operandOf(name, 1, value, 'string');
}

defineBuiltin('urlquery.encode', {
  fn: ([value]) => queryEscape(textOperand('urlquery.encode', value)),
});

defineBuiltin('urlquery.decode', {
  fn: ([value]) => {
    const got = queryUnescape(textOperand('urlquery.decode', value));
    if (got.escape !== undefined) throw escapeError('urlquery.decode', got.escape);
    return got.text;
  },
});

/** The values `value` contributes under its key, or the values type error. */
function valuesOf(value) {
  const items = typeof value === 'string' ? [value]
    : isArray(value) ? value
      : isSet(value) ? value.values()
        : null;
  if (items === null || items.some((item) => typeof item !== 'string')) {
    throw operandError('urlquery.encode_object', 1, 'values must be string, array[string], or set[string]');
  }
  return items;
}

defineBuiltin('urlquery.encode_object', {
  fn: ([value]) => {
    const object = operandOf('urlquery.encode_object', 1, value, 'object');
    const byKey = new Map();
    for (const [key, item] of object.entries()) {
      byKey.set(typeof key === 'string' ? key : builtinOf('json.marshal').fn([key]), item);
    }
    const pairs = [];
    for (const key of [...byKey.keys()].sort(compareStrings)) {
      for (const item of valuesOf(byKey.get(key))) pairs.push(`${queryEscape(key)}=${queryEscape(item)}`);
    }
    return pairs.join('&');
  },
});

defineBuiltin('urlquery.decode_object', {
  fn: ([value]) => {
    const query = textOperand('urlquery.decode_object', value);
    const byKey = new Map();
    let escape = null;
    let semicolon = false;
    for (const part of query.split('&')) {
      if (part.includes(';')) {
        semicolon = true;
        continue;
      }
      if (part === '') continue;
      const at = part.indexOf('=');
      const key = queryUnescape(at < 0 ? part : part.slice(0, at));
      const item = key.escape === undefined ? queryUnescape(at < 0 ? '' : part.slice(at + 1)) : key;
      if (item.escape !== undefined) {
        if (escape === null) escape = item.escape;
        continue;
      }
      if (!byKey.has(key.text)) byKey.set(key.text, []);
      byKey.get(key.text).push(item.text);
    }
    if (semicolon) throw builtinError('urlquery.decode_object', 'invalid semicolon separator in query');
    if (escape !== null) throw escapeError('urlquery.decode_object', escape);
    return objectOf([...byKey].map(([key, items]) => [key, arrayOf(items)]));
  },
});
