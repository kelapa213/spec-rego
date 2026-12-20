// L065-json-marshal: json.marshal (DESIGN.md "Leaves"): the compact JSON text Go's encoding/json writes for the value,
// as OPA v1.23.0 gives it. Numbers keep their written text (`1.50`, `1e3`), sets are arrays in set order, objects have
// their keys as strings (a non-string key becomes its own JSON text) sorted by code point, and strings escape `<`, `>`,
// `&`, U+2028 and U+2029 as \u00XX / \u20XX the way Go's HTML-safe encoder does.

import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isArray, isObject, isSet, isString } from '../core/value.js';

const HTML_UNSAFE = new Set(['<', '>', '&', '\u2028', '\u2029']);

function quote(s) {
  let out = '';
  for (const ch of JSON.stringify(s)) {
    out += HTML_UNSAFE.has(ch) ? `\\u${ch.codePointAt(0).toString(16).padStart(4, '0')}` : ch;
  }
  return out;
}

function encode(v) {
  if (isString(v)) return quote(v);
  if (isArray(v) || isSet(v)) return `[${(isSet(v) ? v.values() : v).map(encode).join(',')}]`;
  if (isObject(v)) {
    const named = v.entries().map(([k, x]) => [isString(k) ? k : encode(k), x]);
    named.sort((a, b) => compareStrings(a[0], b[0]));
    return `{${named.map(([k, x]) => `${quote(k)}:${encode(x)}`).join(',')}}`;
  }
  if (v === null || v === true || v === false) return String(v);
  return v.text;
}

defineBuiltin('json.marshal', { fn: ([x]) => encode(x) });
