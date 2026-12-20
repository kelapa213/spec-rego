// Reading JSON text as OPA v1.23.0's json.unmarshal reads it: util.UnmarshalJSON, a json.Decoder with UseNumber that
// decodes the first value and then reads one more token, on Go 1.27's encoding/json (its json/v2 engine, jsontext,
// with the v1 options). The grammar, the order of its checks and the words of its errors (after the v1 rewording that
// encoding/json applies to them) follow Go's encoding/json/jsontext and internal/jsonwire (Go, BSD-3-Clause).
// The value is built here too, without recursion: numbers keep their text, of a repeated key the later stands, and a
// \u escape of a lone surrogate reads as U+FFFD.

import { RegoNumber } from '../../core/number.js';
import { arrayOf, objectOf } from '../../core/value.js';
import { asciiOf, bytePrefix, quoteRune, quoteRuneAt, textOfPrefix } from './quote.js';

/** A text Go's decoder refuses: `message` is Go's error text. */
export class JsonTextError extends Error {
  constructor(message) {
    super(message);
    this.name = 'JsonTextError';
  }
}

const TRUNCATED = 'unexpected EOF';
const MAX_DEPTH = 10000;
const START = 'looking for beginning of value';
const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

const fail = (message) => {
  throw new JsonTextError(message);
};
const truncated = () => fail(TRUNCATED);
const badChar = (text, i, where) => fail(`invalid character ${quoteRuneAt(text, i)} ${where}`);
const isDigit = (ch) => ch !== undefined && ch >= '0' && ch <= '9';
const isHex = (s) => /^[0-9a-fA-F]{4}$/.test(s);

/** The index of the first character at or after `i` that is not JSON whitespace. */
export function skipSpace(text, i) {
  let j = i;
  while (j < text.length && (text[j] === ' ' || text[j] === '\t' || text[j] === '\n' || text[j] === '\r')) j++;
  return j;
}

function scanLiteral(text, i, word) {
  for (let k = 0; k < word.length; k++) {
    if (i + k >= text.length) truncated();
    if (text[i + k] !== word[k]) fail(`invalid character ${quoteRuneAt(text, i + k)} in literal ${word} (expecting ${quoteRune(word[k])})`);
  }
  return i + word.length;
}

function scanDigits(text, i) {
  let j = i;
  if (j >= text.length) truncated();
  if (!isDigit(text[j])) badChar(text, j, 'in numeric literal');
  while (isDigit(text[j])) j++;
  return j;
}

/** The index after the number at `i`. */
export function scanNumber(text, i) {
  let j = text[i] === '-' ? i + 1 : i;
  if (j >= text.length) truncated();
  j = text[j] === '0' ? j + 1 : scanDigits(text, j);
  if (text[j] === '.') j = scanDigits(text, j + 1);
  if (text[j] === 'e' || text[j] === 'E') {
    j++;
    if (text[j] === '+' || text[j] === '-') j++;
    j = scanDigits(text, j);
  }
  return j;
}

// A \u escape at `i` (the backslash): six bytes, or a refusal naming what there is of them.
function scanUnicodeEscape(text, i) {
  const prefix = bytePrefix(text, i, 6);
  const ascii = asciiOf(prefix);
  if (prefix.length < 6) {
    const partial = ascii !== null && /^\\u[0-9a-fA-F]{0,4}$/.test(ascii);
    if (partial) truncated();
    fail(`invalid escape sequence ${textOfPrefix(prefix)} in string`);
  }
  if (ascii === null || !isHex(ascii.slice(2))) fail(`invalid escape sequence ${textOfPrefix(prefix)} in string`);
  return i + 6;
}

/** The index after the string whose opening quote is at `i`. */
export function scanString(text, i) {
  let j = i + 1;
  for (;;) {
    if (j >= text.length) truncated();
    const c = text.charCodeAt(j);
    if (c === 0x22) return j + 1;
    if (c === 0x5c) {
      if (j + 1 >= text.length) truncated();
      const e = text[j + 1];
      if (e === 'u') j = scanUnicodeEscape(text, j);
      else if (Object.hasOwn(ESCAPES, e)) j += 2;
      else fail(`invalid escape sequence ${textOfPrefix(bytePrefix(text, j, 2))} in string`);
    } else if (c < 0x20) {
      badChar(text, j, 'in string');
    } else {
      j++;
    }
  }
}

/** The string value of the (scanned, valid) JSON string text[i, end). */
export function stringValue(text, i, end) {
  const inner = text.slice(i + 1, end - 1);
  if (!inner.includes('\\')) return inner;
  let out = '';
  for (let j = 0; j < inner.length; j++) {
    if (inner[j] !== '\\') {
      out += inner[j];
      continue;
    }
    const e = inner[++j];
    if (e === 'u') {
      out += String.fromCharCode(parseInt(inner.slice(j + 1, j + 5), 16));
      j += 4;
    } else {
      out += ESCAPES[e];
    }
  }
  return out.toWellFormed();
}

// A scalar at `i`: [its value, the index after it].
function scanScalar(text, i) {
  const ch = text[i];
  if (ch === 'n') return [null, scanLiteral(text, i, 'null')];
  if (ch === 't') return [true, scanLiteral(text, i, 'true')];
  if (ch === 'f') return [false, scanLiteral(text, i, 'false')];
  if (ch === '"') {
    const end = scanString(text, i);
    return [stringValue(text, i, end), end];
  }
  if (ch === '-' || isDigit(ch)) {
    const end = scanNumber(text, i);
    return [new RegoNumber(text.slice(i, end)), end];
  }
  return badChar(text, i, START);
}

// An object member's name at `i` and its colon: [the name, the index of its value].
function scanName(text, i) {
  if (text[i] !== '"') badChar(text, i, 'looking for beginning of object key string');
  const end = scanString(text, i);
  const colon = skipSpace(text, end);
  if (colon >= text.length) truncated();
  if (text[colon] !== ':') badChar(text, colon, 'after object key');
  const at = skipSpace(text, colon + 1);
  if (at >= text.length) truncated();
  return [stringValue(text, i, end), at];
}

const nextAt = (text, i) => {
  const j = skipSpace(text, i);
  if (j >= text.length) truncated();
  return j;
};

// Opens the container at `i` on `stack`: the index of its first member, or of its end when it is empty.
function open(text, i, stack) {
  if (stack.length === MAX_DEPTH) fail('exceeded max depth');
  const frame = { object: text[i] === '{', items: [], name: null };
  stack.push(frame);
  return nextAt(text, i + 1);
}

function close(stack) {
  const frame = stack.pop();
  return frame.object ? objectOf(frame.items) : arrayOf(frame.items);
}

function store(frame, value) {
  if (frame.object) frame.items.push([frame.name, value]);
  else frame.items.push(value);
}

/**
 * Scans the JSON value at `start` (a character that is not whitespace): [the value, the index after it]. Throws a
 * JsonTextError with Go's message when the text is not one.
 */
export function scanValue(text, start) {
  const stack = [];
  let i = start;
  let value;
  for (;;) {
    const ch = text[i];
    if (ch === '{' || ch === '[') {
      i = open(text, i, stack);
      const frame = stack[stack.length - 1];
      if (text[i] === (frame.object ? '}' : ']')) {
        value = close(stack);
        i++;
      } else {
        if (frame.object) [frame.name, i] = scanName(text, i);
        continue;
      }
    } else {
      [value, i] = scanScalar(text, i);
    }
    // After a value: store it, then a comma, or the container's end (repeatedly).
    for (;;) {
      if (stack.length === 0) return [value, i];
      const frame = stack[stack.length - 1];
      store(frame, value);
      i = nextAt(text, i);
      if (text[i] === ',') {
        i = nextAt(text, i + 1);
        if (frame.object) [frame.name, i] = scanName(text, i);
        break;
      }
      if (text[i] !== (frame.object ? '}' : ']')) badChar(text, i, frame.object ? 'after object key:value pair' : 'after array element');
      value = close(stack);
      i++;
    }
  }
}

const afterTop = (what) => fail(`error: invalid character '${what}' after top-level value`);

// The token json.Decoder.Token reads after the first value: nothing, a null or whitespace pass; anything else fails.
function checkNextToken(text, end) {
  const i = skipSpace(text, end);
  if (i >= text.length) return;
  const ch = text[i];
  if (ch === 'n') {
    scanLiteral(text, i, 'null');
    return;
  }
  if (ch === 't' || ch === 'f') {
    const word = ch === 't' ? 'true' : 'false';
    scanLiteral(text, i, word);
    afterTop(`%!s(bool=${word})`);
  }
  if (ch === '"') afterTop(stringValue(text, i, scanString(text, i)));
  if (ch === '-' || isDigit(ch)) afterTop(text.slice(i, scanNumber(text, i)));
  if (ch === '{' || ch === '[') afterTop(ch);
  badChar(text, i, START);
}

/** The first JSON value of `text`, as json.unmarshal decodes it; throws a JsonTextError with Go's message. */
export function decodeFirst(text) {
  const i = skipSpace(text, 0);
  if (i >= text.length) fail('EOF');
  if (text[i] === ',' || text[i] === ':') badChar(text, i, START);
  const [value, end] = scanValue(text, i);
  checkNextToken(text, end);
  return value;
}

/** Whether `text` is exactly one JSON value with whitespace around it (Go's json.Valid). */
export function isValidText(text) {
  const i = skipSpace(text, 0);
  if (i >= text.length || text[i] === ',' || text[i] === ':') return false;
  try {
    return skipSpace(text, scanValue(text, i)[1]) === text.length;
  } catch (e) {
    if (e instanceof JsonTextError) return false;
    throw e;
  }
}
