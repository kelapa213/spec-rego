// L088-jwt-decode: io.jwt.decode. Its row is in DESIGN.md "Leaves". OPA v1.23.0, probed
// against the pinned binary; the order of its checks is the semantics:
//
// - The token splits on "."; one section is "encoded JWT had no period separators", any
//   count but three is "encoded JWT must have 3 sections, found N" (a JWE compact form of
//   five sections gets that, not the JWE refusal). A non-string operand is the usual
//   eval_type_error; every failure below is eval_builtin_error (undefined when not strict).
// - Each section decodes as OPA base64url does (L070): a section ending in "=" is taken as
//   it stands, a byte length of 1 mod 4 without that is "illegal base64url string: <text>",
//   any other unpadded section is padded to a multiple of 4 first (error indices then count
//   into the padded text: "Zg\n" fails at byte 4). Inside, Go padded decoding: "\r"/"\n"
//   skipped anywhere, a padded quantum last but newlines, CorruptInputError indices exactly
//   as L070 documents. The refusal names the section: "JWT header/payload/signature had
//   invalid encoding: ...". Padding is therefore accepted when correct ("AQ==") and the
//   alphabet is the URL one ("+"/"/" fail at their byte).
// - The header section is decoded and read as JSON first, before the payload is touched:
//   a bad text is "bad JWT header: invalid JSON: <Go scanner message>" (number refusals
//   included, "invalid number: number too big"), a non-object is "bad JWT header: decoded
//   JSON type was not an Object". Numbers keep their exact text and a repeated key keeps
//   its last value (L067 unmarshal); invalid UTF-8 bytes in a string read as one U+FFFD
//   each, outside a string they are quoted as Go quotes the byte ("\xff").
// - A header holding an "enc" key, of any value, is "JWT is a JWE object, which is not
//   supported", decided before payload and signature are decoded. A header whose "cty" is
//   exactly "JWT" is nested: the payload section decodes to an inner token, usually a
//   JSON string holding it, and decoding restarts on it with any leading and trailing
//   quote characters (both kinds, any number) trimmed, the outer signature never read
//   (a bad outer signature still succeeds); inner refusals surface unchanged, and a
//   payload that is no token at all refuses as a token would. Any other "cty" string is
//   an ordinary header.
// - Otherwise the payload section decodes and reads as JSON the same way, without the
//   "bad JWT header: " prefix, and only then is the signature section decoded; it returns
//   as lowercase hex (empty section, empty string). The result is [header, payload, hex].
// - One OPA bug is not reproduced: a "cty" that is not a string panics the binary
//   (interface conversion in builtinJWTDecode), so no case can carry its answer; here a
//   non-string "cty" is simply not "JWT" and the token decodes ordinarily.

import { builtinError, operandOf } from "../core/operands.js";
import { defineBuiltin } from "../core/registry.js";
import { arrayOf, isObject } from "../core/value.js";
import { unmarshal } from "./json-unmarshal.js";

const NAME = "io.jwt.decode";
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const HEXDIGITS = "0123456789abcdef";

// An undecodable byte b of a decoded section is carried through the JSON text as the lone
// surrogate U+DC00+b: inside a JSON string the L067 reader well-forms it to U+FFFD, as Go
// coerces the byte, and in a scanner message it can be turned back into Go byte quoting,
// which a genuine U+FFFD in the bytes could not be told apart from.
const isPlaceholder = (cp) => cp >= 0xdc80 && cp <= 0xdcff;

/** The bytes of a token section: UTF-8, a placeholder surrogate its one original byte. */
function sectionBytes(text) {
  const bytes = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (isPlaceholder(cp)) {
      bytes.push(cp - 0xdc00);
    } else if (cp < 0x80) {
      bytes.push(cp);
    } else {
      const width = cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      let rest = cp;
      const tail = [];
      while (tail.length < width - 1) {
        tail.unshift(0x80 + (rest % 64));
        rest = Math.floor(rest / 64);
      }
      bytes.push([0xc0, 0xe0, 0xf0][width - 2] + rest, ...tail);
    }
  }
  return bytes;
}

// [width, second-byte low, second-byte high] for a UTF-8 lead byte under Go acceptance
// (overlong forms, surrogates and past U+10FFFF refused), or null when it leads nothing.
function leadShape(b) {
  if (b >= 0xc2 && b <= 0xdf) return [2, 0x80, 0xbf];
  if (b === 0xe0) return [3, 0xa0, 0xbf];
  if (b === 0xed) return [3, 0x80, 0x9f];
  if (b >= 0xe1 && b <= 0xef) return [3, 0x80, 0xbf];
  if (b === 0xf0) return [4, 0x90, 0xbf];
  if (b === 0xf4) return [4, 0x80, 0x8f];
  if (b >= 0xf1 && b <= 0xf3) return [4, 0x80, 0xbf];
  return null;
}

/** Decoded bytes as text: valid UTF-8 itself, each undecodable byte a placeholder. */
function textOfBytes(bytes) {
  let text = "";
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      text += String.fromCharCode(b);
      i += 1;
      continue;
    }
    const shape = leadShape(b);
    let cp = -1;
    if (shape !== null && i + shape[0] <= bytes.length) {
      const second = bytes[i + 1];
      if (second >= shape[1] && second <= shape[2]) {
        cp = b % (2 ** (8 - shape[0]));
        for (let k = 1; k < shape[0]; k += 1) {
          const cont = bytes[i + k];
          if (k > 1 && (cont < 0x80 || cont > 0xbf)) cp = -1;
          if (cp >= 0) cp = cp * 64 + (cont % 64);
        }
      }
    }
    if (cp < 0) {
      text += String.fromCharCode(0xdc00 + b);
      i += 1;
    } else {
      text += String.fromCodePoint(cp);
      i += shape[0];
    }
  }
  return text;
}

const encodingError = (label, detail) =>
  builtinError(NAME, `JWT ${label} had invalid encoding: ${detail}`);

/**
 * The check from a pad byte closing a quantum of held values: two held values
 * need a second pad byte (newlines may intervene), three are complete at once, fewer is
 * corrupt at the pad; after the quantum only newlines may follow.
 */
function padEnd(bytes, at, held, badAt) {
  if (held < 2) badAt(at);
  let next = at + 1;
  if (held === 2) {
    while (next < bytes.length && (bytes[next] === 0x0d || bytes[next] === 0x0a)) next += 1;
    if (next >= bytes.length) badAt(bytes.length);
    if (bytes[next] !== 0x3d) badAt(next - 1);
    next += 1;
  }
  while (next < bytes.length && (bytes[next] === 0x0d || bytes[next] === 0x0a)) next += 1;
  if (next < bytes.length) badAt(next);
}

/**
 * The bytes of one section, or its encoding refusal. `label` is header, payload or
 * signature. The padded text is scanned a quantum at a time; `badAt` is Go byte index.
 */
function decodeSection(text, label) {
  const raw = sectionBytes(text);
  const last = raw[raw.length - 1];
  if (last !== 0x3d && raw.length % 4 === 1) {
    throw encodingError(label, `illegal base64url string: ${text.toWellFormed()}`);
  }
  const bytes = [...raw];
  while (last !== 0x3d && bytes.length % 4 !== 0) bytes.push(0x3d);
  const out = [];
  let quantum = [];
  const emit = () => {
    out.push(quantum[0] * 4 + Math.floor(quantum[1] / 16));
    if (quantum.length > 2) out.push((quantum[1] % 16) * 16 + Math.floor(quantum[2] / 4));
    if (quantum.length > 3) out.push((quantum[2] % 4) * 64 + quantum[3]);
  };
  const badAt = (at) => {
    throw encodingError(label, `illegal base64 data at input byte ${at}`);
  };
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === 0x0d || b === 0x0a) {
      i += 1;
    } else if (b === 0x3d) {
      padEnd(bytes, i, quantum.length, badAt);
      emit();
      return out;
    } else {
      const value = b < 0x80 ? ALPHABET.indexOf(String.fromCharCode(b)) : -1;
      if (value < 0) badAt(i);
      quantum.push(value);
      i += 1;
      if (quantum.length === 4) {
        emit();
        quantum = [];
      }
    }
  }
  if (quantum.length !== 0) badAt(bytes.length - quantum.length);
  return out;
}

// Go quoting of an escape sequence the scanner refuses, where the L067 reader message
// (backquoted text) is not Go: a sequence holding a space, a backtick, a control or an
// undecodable byte is double-quoted with byte escapes, and a lone escape character past
// ASCII is the one byte Go scanner saw, not the whole character.
function fixEscapeMessage(message) {
  const found = /^invalid escape sequence `([\s\S]*)` in string$/.exec(message);
  if (found === null) return message;
  let content = found[1];
  if (content.startsWith("\\u")) {
    // The reader took four UTF-16 units after the u; Go scanner took four bytes, so the
    // context is those bytes read back as text (a two-byte character ends it sooner).
    const bytes = [];
    for (const ch of content.slice(2)) {
      const cp = ch.codePointAt(0);
      if (cp >= 0xd800 && cp <= 0xdbff) bytes.push(0xf0);
      else bytes.push(...sectionBytes(ch));
    }
    content = `\\u${textOfBytes(bytes.slice(0, 4))}`;
  } else if ([...content].length === 2) {
    const cp = [...content][1].codePointAt(0);
    if (cp >= 0x80) {
      const byte = cp >= 0xd800 && cp <= 0xdbff ? 0xf0 : sectionBytes(content[1])[0];
      content = `\\${String.fromCharCode(0xdc00 + byte)}`;
    }
  }
  const backquotable = [...content].every((ch) => {
    const cp = ch.codePointAt(0);
    return cp > 0x20 && cp !== 0x7f && ch !== "`" && !isPlaceholder(cp) && !(cp >= 0xd800 && cp <= 0xdfff);
  });
  if (backquotable) return `invalid escape sequence \`${content}\` in string`;
  let quoted = "";
  for (const ch of content) {
    const cp = ch.codePointAt(0);
    if (isPlaceholder(cp)) quoted += `\\x${(cp - 0xdc00).toString(16).padStart(2, "0")}`;
    else if (ch === "\\" || ch === "\"") quoted += `\\${ch}`;
    else if (ch === "\t") quoted += "\\t";
    else if (ch === "\n") quoted += "\\n";
    else if (ch === "\r") quoted += "\\r";
    else if (cp < 0x20 || cp === 0x7f) quoted += `\\x${cp.toString(16).padStart(2, "0")}`;
    else quoted += ch;
  }
  return `invalid escape sequence "${quoted}" in string`;
}

/** A scanner message with placeholders turned back into Go byte quoting. */
function fixMessage(message) {
  return fixEscapeMessage(message)
    .replace(/\\udc([89a-f][0-9a-f])/g, "\\x$1")
    .replace(/[\udc80-\udcff]/g, (ch) => `\\x${(ch.charCodeAt(0) - 0xdc00).toString(16)}`);
}

/** The JSON object of a decoded section; `prefix` is "bad JWT header: " or "". */
function jsonObject(bytes, prefix) {
  let value;
  try {
    value = unmarshal(NAME, textOfBytes(bytes));
  } catch (e) {
    const detail = e.message.startsWith(`${NAME}: `) ? e.message.slice(NAME.length + 2) : e.message;
    throw builtinError(NAME, `${prefix}invalid JSON: ${fixMessage(detail)}`);
  }
  if (!isObject(value)) throw builtinError(NAME, `${prefix}decoded JSON type was not an Object`);
  return value;
}

/**
 * io.jwt.decode of `token` (already a string): [header, payload, signature hex] as Rego
 * values, or the builtin refusal. Exported for the verify_hs leaf that builds on this.
 */
export function decodeJwt(token) {
  let current = token;
  for (;;) {
    const sections = current.split(".");
    if (sections.length === 1) throw builtinError(NAME, "encoded JWT had no period separators");
    if (sections.length !== 3) {
      throw builtinError(NAME, `encoded JWT must have 3 sections, found ${sections.length}`);
    }
    const header = jsonObject(decodeSection(sections[0], "header"), "bad JWT header: ");
    if (header.has("enc")) {
      throw builtinError(NAME, "JWT is a JWE object, which is not supported");
    }
    const payloadBytes = decodeSection(sections[1], "payload");
    if (header.get("cty") === "JWT") {
      current = textOfBytes(payloadBytes).replace(/^["']+|["']+$/g, "");
      continue;
    }
    const payload = jsonObject(payloadBytes, "");
    const signature = decodeSection(sections[2], "signature")
      .map((b) => HEXDIGITS[Math.floor(b / 16)] + HEXDIGITS[b % 16])
      .join("");
    return arrayOf([header, payload, signature]);
  }
}

defineBuiltin(NAME, {
  fn: ([token]) => decodeJwt(operandOf(NAME, 1, token, "string")),
});
