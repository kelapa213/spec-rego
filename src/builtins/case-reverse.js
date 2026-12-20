// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse. Its row is in
// DESIGN.md "Leaves".
//
// Matches OPA v1.23.0 (v1/topdown/strings.go: builtinLower, builtinUpper, builtinReverse):
// - lower / upper map each Unicode code point (rune) independently using Go 1.27.4's
//   unicode.ToLower / unicode.ToUpper tables (no 1-to-many expansions, no context-sensitive final
//   sigma rule).
// - strings.reverse reverses Unicode code points (runes), never splitting UTF-16 surrogate pairs.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { LOWER_RANGES, UPPER_RANGES } from './case-reverse/tables.js';

function mapRune(cp, table) {
  let lo = 0;
  let hi = (table.length >> 2) - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const base = mid << 2;
    const start = table[base];
    if (cp < start) hi = mid - 1;
    else if (cp > table[base + 1]) lo = mid + 1;
    else return (cp - start) % table[base + 2] === 0 ? cp + table[base + 3] : cp;
  }
  return cp;
}

function mapStringCase(s, table) {
  let out = '';
  let copied = 0;
  for (let i = 0; i < s.length; i += 1) {
    const cp = s.codePointAt(i);
    const step = cp > 0xffff ? 2 : 1;
    const mapped = mapRune(cp, table);
    if (mapped !== cp) {
      out += s.slice(copied, i) + String.fromCodePoint(mapped);
      copied = i + step;
    }
    if (step === 2) i += 1;
  }
  return copied === 0 ? s : out + s.slice(copied);
}

function lowerBuiltin([raw]) {
  return mapStringCase(operandOf('lower', 1, raw, 'string'), LOWER_RANGES);
}

function upperBuiltin([raw]) {
  return mapStringCase(operandOf('upper', 1, raw, 'string'), UPPER_RANGES);
}

function reverseBuiltin([raw]) {
  const s = operandOf('strings.reverse', 1, raw, 'string');
  return [...s].reverse().join('');
}

defineBuiltin('lower', { fn: lowerBuiltin });
defineBuiltin('upper', { fn: upperBuiltin });
defineBuiltin('strings.reverse', { fn: reverseBuiltin });
