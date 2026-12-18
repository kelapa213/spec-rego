// L065-json-marshal: json.marshal: Go's encoding of a value. Its row is in DESIGN.md "Leaves".
// OPA v1.23.0 hands the value to Go's encoding/json (HTML escaping on): a string is written with
// <, > and & as \u003c, \u003e and \u0026, U+2028/U+2029 escaped, the short escapes \b \f \n \r \t
// kept, every other control as \u00xx, and all else (DEL included) as itself; a lone surrogate,
// Go's invalid UTF-8, as \ufffd. A number is its exact text, never reformatted (1.0, 1E+3 and
// 1e999 stand). A set is an array of its elements in compare() order. An object goes through a
// Go map keyed by each key's own marshal text (a string key as itself): entries are inserted in
// compare() order of keys, so of two keys with one marshal text ({1: .., "1": ..}) the later in
// that order stands, and the map is then written with its keys in code point order, escaped as
// any string. json.marshal takes any value and never fails.

import { InternalError } from '../core/errors.js';
import { RegoNumber, decimalOf } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoObject, RegoSet, compareStrings } from '../core/value.js';

const ESCAPES = {
  '"': '\\"',
  '\\': '\\\\',
  '\b': '\\b',
  '\f': '\\f',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
};

// `s` as Go's encoding/json writes a string, quotes included.
function quoteJSON(s) {
  let out = '"';
  for (const ch of s) {
    const esc = ESCAPES[ch];
    if (esc !== undefined) out += esc;
    else {
      const cp = ch.codePointAt(0);
      if (cp < 0x20 || cp === 0x2028 || cp === 0x2029) out += `\\u${cp.toString(16).padStart(4, '0')}`;
      else if (cp >= 0xd800 && cp <= 0xdfff) out += '\\ufffd';
      else out += ch;
    }
  }
  return `${out}"`;
}

// The map key an object entry is written under: a string key as itself, any other key as its marshal text.
function keyText(key) {
  return typeof key === 'string' ? key : marshal(key);
}

function marshalObject(value) {
  const byKey = new Map();
  for (const [key, item] of value.entries()) byKey.set(keyText(key), item);
  const keys = [...byKey.keys()].sort(compareStrings);
  return `{${keys.map((key) => `${quoteJSON(key)}:${marshal(byKey.get(key))}`).join(',')}}`;
}

// The text of a number: its own, except an integer written in the computed-float form
// d.ddde+XX (the arithmetic leaf's text for an integer-valued float, where OPA's
// FloatToNumber writes the plain integer): that form expands to the plain integer. A literal
// written in exactly that form is indistinguishable from a computed one and expands too.
function numberText(value) {
  if (!/^-?[0-9](\.[0-9]+)?e\+[0-9][0-9]+$/.test(value.text)) return value.text;
  const d = decimalOf(value);
  if (d.sign === 0 || d.exp < BigInt(d.digits.length) || d.exp > 100000n) return value.text;
  const zeros = '0'.repeat(Number(d.exp) - d.digits.length);
  return `${d.sign < 0 ? '-' : ''}${d.digits}${zeros}`;
}

// marshal(value): the JSON text json.marshal writes for `value`.
export function marshal(value) {
  if (value === null) return 'null';
  if (value === true || value === false) return String(value);
  if (value instanceof RegoNumber) return numberText(value);
  if (typeof value === 'string') return quoteJSON(value);
  if (Array.isArray(value)) return `[${value.map(marshal).join(',')}]`;
  if (value instanceof RegoSet) return `[${value.values().map(marshal).join(',')}]`;
  if (value instanceof RegoObject) return marshalObject(value);
  throw new InternalError(`not a Rego value: ${String(value)}`);
}

defineBuiltin('json.marshal', { fn: ([value]) => marshal(value) });
