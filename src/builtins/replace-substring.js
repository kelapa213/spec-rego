// L060-replace-substring: replace, strings.replace_n, substring. Its row is in DESIGN.md "Leaves".
//
// replace and strings.replace_n are Go's strings.Replacer (replace over the one pair): left to right, at each place
// the first key in key order that matches there wins (OPA sorts the pattern object's keys), its value is written and
// the scan goes on after it, so a replacement is never read again. An empty key matches at every byte once, before
// the other keys are tried there, so it splits a multi-byte character into bytes that are no UTF-8 on their own: each
// such byte reads back as U+FFFD, as OPA's JSON output writes it. substring counts code points: from the offset (past
// the end, the empty string; below zero, an error), `length` of them or, for a negative length, all that remain; both
// are integer numbers as OPA reads one (a fraction of zeros allowed, as in 1.0).


import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare } from '../core/value.js';

defineBuiltin('replace', {
  fn: ([s, old, replacement]) => {
    operandOf('replace', 1, s, 'string');
    operandOf('replace', 2, old, 'string');
    operandOf('replace', 3, replacement, 'string');
    return old === '' ? replaced(s, [[old, replacement]]) : s.split(old).join(replacement);
  },
});

// The [old, new] pairs of the pattern object in key order, every key and value a string (checked in that order).
function pairsOf(patterns) {
  const keys = [...patterns.keys()].sort(compare);
  return keys.map((k) => {
    if (typeof k !== 'string') throw operandError('strings.replace_n', 1, 'non-string key found in pattern object');
    const v = patterns.get(k);
    if (typeof v !== 'string') throw operandError('strings.replace_n', 1, 'non-string value found in pattern object');
    return [k, v];
  });
}

const REPLACEMENT = String.fromCodePoint(0xfffd);

// The UTF-8 bytes of a string, a lone surrogate written as U+FFFD (no Go string holds one).
function utf8Of(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    const tail = [];
    for (let k = 1; k < n; k += 1) {
      tail.unshift(0x80 | (cp & 63));
      cp >>= 6;
    }
    out.push(n === 1 ? cp : ((0xff00 >> n) & 0xff) | cp, ...tail);
  }
  return out;
}

// The text of UTF-8 bytes, each byte that starts no well-formed sequence read as U+FFFD (Go's utf8.DecodeRune).
function decoded(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    const n = b < 0x80 ? 1 : b >= 0xc2 && b < 0xe0 ? 2 : b >= 0xe0 && b < 0xf0 ? 3 : b >= 0xf0 && b < 0xf5 ? 4 : 0;
    const tail = bytes.slice(i + 1, i + n);
    if (n === 0 || tail.length < n - 1 || tail.some((t) => (t & 0xc0) !== 0x80)) {
      out += REPLACEMENT;
      i += 1;
    } else {
      const cp = n === 1 ? b : tail.reduce((acc, t) => (acc << 6) | (t & 63), b & (0xff >> (n + 1)));
      const ok = (n === 2 || cp >= [0, 0, 0, 0x800, 0x10000][n]) && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);
      out += ok ? String.fromCodePoint(cp) : REPLACEMENT;
      i += ok ? n : 1;
    }
  }
  return out;
}

const startsAt = (bytes, key, i) => key.every((k, j) => bytes[i + j] === k);

// genericReplacer.WriteString: the pairs' bytes over the string's bytes.
function replaced(s, pairs) {
  const bytes = utf8Of(s);
  const empty = pairs.find(([k]) => k === '');
  const keyed = pairs.filter(([k]) => k !== '').map(([k, v]) => [utf8Of(k), utf8Of(v)]);
  const fill = empty === undefined ? null : utf8Of(empty[1]);
  const out = [];
  for (let i = 0; i <= bytes.length; ) {
    if (fill !== null) out.push(...fill);
    const hit = keyed.find(([k]) => startsAt(bytes, k, i));
    if (hit !== undefined) {
      out.push(...hit[1]);
      i += hit[0].length;
    } else {
      if (i < bytes.length) out.push(bytes[i]);
      i += 1;
    }
  }
  return decoded(out);
}

defineBuiltin('strings.replace_n', {
  fn: ([patterns, s]) => {
    operandOf('strings.replace_n', 1, patterns, 'object');
    operandOf('strings.replace_n', 2, s, 'string');
    return replaced(s, pairsOf(patterns));
  },
});

// IntOperand: an integer number operand (OPA's util.Atoi64 reading of its text), else a type error.
function intOperand(n, pos) {
  operandOf('substring', pos, n, 'number');
  const m = /^(-?[0-9]+)(?:\.0*)?$/.exec(n.text);
  const i = m === null ? null : BigInt(m[1]);
  if (i === null || i < -(2n ** 63n) || i > 2n ** 63n - 1n) {
    throw operandError('substring', pos, 'must be integer number but got floating-point number');
  }
  return Number(i);
}

defineBuiltin('substring', {
  fn: ([s, offset, length]) => {
    operandOf('substring', 1, s, 'string');
    const runes = [...s];
    const start = intOperand(offset, 2);
    const n = intOperand(length, 3);
    if (start < 0) throw builtinError('substring', 'negative offset');
    if (start >= runes.length) return '';
    return runes.slice(start, n < 0 ? runes.length : Math.min(runes.length, start + n)).join('');
  },
});
