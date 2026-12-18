// L073-re2 escapes and character classes, the item half of parse.js: one escape after a
// backslash (\d, \p{Greek}, \x41, \101, \. and the invalid ones Go refuses, \1 and \y among
// them) and one [...] class (ranges, Perl and POSIX classes, \p tables, a leading ] literal,
// ^ negation). The parser object carries the runes, the cursor and Go's error snippets.

import { classPredicate, perlRanges, posixRanges, setPredicate, unicodePredicate } from './classes.js';

const isOctal = (cp) => cp >= 0x30 && cp <= 0x37;
const isHex = (cp) => (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x46) || (cp >= 0x61 && cp <= 0x66);
// A letter or digit (any script) may not be escaped bare; punctuation and _ may.
const isAlnum = (cp) => (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) || cp > 0x7f;

/**
 * One escape after the backslash (the cursor is on the escaped rune, `from` at the
 * backslash): {cp} a literal rune, or {set} a class predicate. \b, \B, \A, \z and \Q reach
 * here only inside a class, where Go refuses them as invalid escapes like any other letter.
 */
export function escapeItem(p, from) {
  const cp = p.peek();
  const letter = String.fromCodePoint(cp);
  if (perlRanges(letter) !== null || letter === 'D' || letter === 'S' || letter === 'W') {
    p.pos += 1;
    return { set: setPredicate(perlRanges(letter.toLowerCase()), null, letter !== letter.toLowerCase()) };
  }
  if (letter === 'p' || letter === 'P') return { set: unicodeItem(p, from, letter === 'P') };
  const simple = { a: 7, f: 12, t: 9, n: 10, r: 13, v: 11 }[letter];
  if (simple !== undefined) {
    p.pos += 1;
    return { cp: simple };
  }
  if (letter === 'x') return { cp: hexItem(p, from) };
  if (isOctal(cp)) return { cp: octalItem(p, from) };
  if (!isAlnum(cp) || cp === 0x5f) {
    p.pos += 1;
    return { cp };
  }
  p.fail('invalid escape sequence', from, p.pos + 1);
  return null;
}

// \pN, \p{Name}, \PN, \P{Name}, with ^ negation inside the braces; an unknown table is
// Go's invalid character class range, quoted whole.
function unicodeItem(p, from, negated) {
  p.pos += 1;
  let name;
  if (p.peek() === 0x7b) {
    let at = p.pos + 1;
    while (at < p.runes.length && p.runes[at].cp !== 0x7d) at += 1;
    if (at >= p.runes.length) p.fail('invalid character class range', from, p.runes.length);
    name = p.slice(p.pos + 1, at);
    p.pos = at + 1;
  } else if (p.pos < p.runes.length) {
    name = p.slice(p.pos, p.pos + 1);
    p.pos += 1;
  } else {
    p.fail('invalid character class range', from, p.pos);
  }
  if (name.startsWith('^')) {
    negated = !negated;
    name = name.slice(1);
  }
  const predicate = unicodePredicate(name);
  if (predicate === null) p.fail('invalid character class range', from, p.pos);
  return setPredicate(null, predicate, negated);
}

// \xHH or \x{...}: Go quotes \x and the two runes after it, or the braced form up to the
// offending digit, the closing brace excluded.
function hexItem(p, from) {
  p.pos += 1;
  if (p.peek() !== 0x7b) {
    let value = 0;
    for (let n = 0; n < 2; n += 1) {
      if (!isHex(p.peek())) p.fail('invalid escape sequence', from, Math.min(from + 4, p.runes.length));
      value = value * 16 + parseInt(String.fromCodePoint(p.peek()), 16);
      p.pos += 1;
    }
    return value;
  }
  let at = p.pos + 1;
  let value = 0;
  let digits = 0;
  while (at < p.runes.length && isHex(p.runes[at].cp)) {
    value = value * 16 + parseInt(String.fromCodePoint(p.runes[at].cp), 16);
    digits += 1;
    at += 1;
    if (value > 0x10ffff) p.fail('invalid escape sequence', from, at);
  }
  if (digits === 0 || at >= p.runes.length || p.runes[at].cp !== 0x7d) {
    p.fail('invalid escape sequence', from, Math.min(at + (digits === 0 ? 1 : 0), p.runes.length));
  }
  p.pos = at + 1;
  return value;
}

// An octal escape: \0 alone, else two or three octal digits (\1 and \7 are invalid).
function octalItem(p, from) {
  let value = 0;
  let digits = 0;
  while (digits < 3 && isOctal(p.peek())) {
    value = value * 8 + (p.peek() - 0x30);
    p.pos += 1;
    digits += 1;
  }
  if (digits === 1 && value !== 0) p.fail('invalid escape sequence', from, p.pos);
  return value;
}

/** One [...] class (the cursor past the [): a class AST node. */
export function parseClass(p, flags, from) {
  let negated = false;
  if (p.peek() === 0x5e) {
    negated = true;
    p.pos += 1;
  }
  const ranges = [];
  const sets = [];
  let first = true;
  for (;;) {
    if (p.pos >= p.runes.length) p.fail('missing closing ]', from, p.runes.length);
    if (p.peek() === 0x5d && !first) {
      p.pos += 1;
      break;
    }
    first = false;
    classItem(p, ranges, sets);
  }
  return { kind: 'class', test: classPredicate(ranges, sets, negated, flags.i) };
}

// One class item, with its range when a - and a single rune follow. A range end that is a
// class (\d, \p, [:alpha:]) is refused in Go's words for each.
function classItem(p, ranges, sets) {
  const from = p.pos;
  const lo = classChar(p, from);
  if (lo.set !== undefined) {
    sets.push(lo.set);
    return;
  }
  if (p.peek() !== 0x2d || p.peek(1) === 0x5d || p.peek(1) === -1) {
    ranges.push([lo.cp, lo.cp]);
    return;
  }
  p.pos += 1;
  const hiFrom = p.pos;
  if (p.peek() === 0x5b && p.peek(1) === 0x3a) p.fail('invalid character class range', from, hiFrom + 1);
  const hi = classChar(p, hiFrom);
  if (hi.set !== undefined) p.fail('invalid escape sequence', hiFrom, hi.escapeEnd);
  if (hi.cp < lo.cp) p.fail('invalid character class range', from, p.pos);
  ranges.push([lo.cp, hi.cp]);
}

// A class member: {cp} one rune, or {set} a class predicate (with where Go's snippet of it
// as a range end stops: \d whole, \p bare). A POSIX [:name:] counts only with its :].
function classChar(p, from) {
  const cp = p.peek();
  if (cp === 0x5b && p.peek(1) === 0x3a) {
    const posix = posixItem(p, from);
    if (posix !== null) return { set: posix };
  }
  if (cp === 0x5c) {
    if (p.pos + 1 >= p.runes.length) p.failTrailingBackslash();
    p.pos += 1;
    const item = escapeItem(p, from);
    if (item.set === undefined) return item;
    const letter = p.runes[from + 1].cp;
    return { set: item.set, escapeEnd: letter === 0x70 || letter === 0x50 ? from + 2 : p.pos };
  }
  p.pos += 1;
  return { cp };
}

function posixItem(p, from) {
  let at = from + 2;
  let negated = false;
  if (p.peek(at - p.pos) === 0x5e) {
    negated = true;
    at += 1;
  }
  const nameFrom = at;
  while (at < p.runes.length && !(p.runes[at].cp === 0x3a && p.peek(at + 1 - p.pos) === 0x5d)) at += 1;
  if (at >= p.runes.length) return null;
  const ranges = posixRanges(p.slice(nameFrom, at));
  if (ranges === null) p.fail('invalid character class range', from, at + 2);
  p.pos = at + 2;
  return setPredicate(ranges, null, negated);
}
