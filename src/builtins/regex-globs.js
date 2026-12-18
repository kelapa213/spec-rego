// L078-regex-globs: regex.globs_match(pattern1, pattern2): whether two patterns over OPA's
// glob subset intersect (probed against OPA v1.23.0). A pattern is a sequence of elements:
// a literal rune (any rune but the specials below, or any rune escaped with a backslash,
// which makes it literal: \. is a dot, \d is the letter d), `.` for any single rune
// (newline included), or a set `[ ... ]` of runes and ranges `a-z` (no negation: ^ and !
// are ordinary members, [] is the empty set, a range end may be escaped, and a `-` that
// is not between two runes is refused). An element may carry one flag: `*` for zero or
// more of it or `+` for one or more; a flag with no element before it (at the start, or
// after another flag) is refused. Everything else (? | ( ) { } ^ $ and the rest) is a
// literal rune. Both patterns are anchored: they intersect when some string matches both
// whole. OPA's matcher has quirks this keeps: a trailing `*` element must still consume
// (a* does not match the empty pattern, ba* does not match b), a `*` element right after
// a flagged element must consume too (a*b*c matches bc and abc, not ac), adjacent flagged
// copies of the same element collapse into one (a+a+ matches a, .+.* matches a), and `.`
// intersects even the empty set ([] against . is true, [] against [a] is false).
// A refused pattern is eval_builtin_error `regex.globs_match: input:<pattern>, pos:<n>,
// <what>: the input provided is invalid`, pos counting runes (1-based, except a trailing
// escape, which counts from 0); pattern 1 is read before pattern 2. A non-string operand
// is the usual eval_type_error, both operands checked before either pattern is read.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'regex.globs_match';

// A refused pattern, in OPA's words.
function refuse(pattern, pos, what) {
  throw builtinError(NAME, `input:${pattern}, pos:${pos}, ${what}: the input provided is invalid`);
}

// The runes of a pattern as code points, each with its character, so positions count
// runes and a range end is quoted as the rune it is.
function runesOf(pattern) {
  return Array.from(pattern, (ch) => ({ ch, cp: ch.codePointAt(0) }));
}

// One set member or range end at runes[i] (an escape makes the next rune literal):
// {cp, ch, at, next}, at the member rune's own index. A trailing escape inside a set is
// refused as one outside is.
function member(pattern, runes, i) {
  if (runes[i].ch !== '\\') return { ...runes[i], at: i, next: i + 1 };
  if (i + 1 >= runes.length) refuse(pattern, i, 'input ends with a \\ (escape) character');
  return { ...runes[i + 1], at: i + 1, next: i + 2 };
}

// The ranges of the set opening at runes[start] (a `[`), and the index past its `]`.
// Members are runes and `lo-hi` ranges; a `-` where a member is due, a `-` with no rune
// after it, a `-` before an unescaped `-`, and a range running backwards are refused,
// as is a set that never closes (pos then the pattern's rune count).
function parseSet(pattern, runes, start) {
  const ranges = [];
  let i = start + 1;
  for (;;) {
    if (i >= runes.length) refuse(pattern, runes.length, 'found [ without matching ]');
    if (runes[i].ch === ']') return { ranges, next: i + 1 };
    if (runes[i].ch === '-') {
      refuse(pattern, i + 1, "range character '-' must be preceded by a Unicode character");
    }
    const lo = member(pattern, runes, i);
    i = lo.next;
    if (i >= runes.length || runes[i].ch !== '-') {
      ranges.push([lo.cp, lo.cp]);
      continue;
    }
    const dash = i;
    i += 1;
    if (i >= runes.length || runes[i].ch === ']' || (runes[i].ch === '\\' && i + 1 >= runes.length)) {
      refuse(pattern, dash + 1, "range character '-' must be followed by a Unicode character");
    }
    if (runes[i].ch === '-') {
      refuse(pattern, i + 1, "range character '-' cannot be followed by a special symbol");
    }
    const hi = member(pattern, runes, i);
    i = hi.next;
    if (hi.cp < lo.cp) {
      refuse(pattern, hi.at + 1, `range is out of order: '${hi.ch}' comes before '${lo.ch}' in Unicode`);
    }
    ranges.push([lo.cp, hi.cp]);
  }
}

// The element at runes[i] before its flag: {kind, ranges, key, next}. kind is 'dot' for
// `.` (ranges null: it intersects everything, even the empty set), 'set' for a set, and
// 'lit' for a literal rune; key tells two copies of the same element apart from two
// elements that merely hold the same runes (a against [a]).
function parseElement(pattern, runes, i) {
  const { ch, cp } = runes[i];
  if (ch === '.') return { kind: 'dot', ranges: null, key: 'dot', next: i + 1 };
  if (ch === '[') {
    const set = parseSet(pattern, runes, i);
    const key = `set:${set.ranges.map(([lo, hi]) => `${lo}-${hi}`).join(',')}`;
    return { kind: 'set', ranges: set.ranges, key, next: set.next };
  }
  if (ch === '\\') {
    const lit = member(pattern, runes, i);
    return { kind: 'lit', ranges: [[lit.cp, lit.cp]], key: `lit:${lit.cp}`, next: lit.next };
  }
  return { kind: 'lit', ranges: [[cp, cp]], key: `lit:${cp}`, next: i + 1 };
}

// A pattern as its elements, each with its flag ('' or '*' or '+'), with OPA's quirks
// folded in: adjacent flagged copies of one element collapse into a single flagged
// element (+ when either copy is +), and a `*` that is last or follows a flagged element
// is read as `+`, so it must consume at least once.
function parsePattern(pattern) {
  const runes = runesOf(pattern);
  const elements = [];
  let i = 0;
  while (i < runes.length) {
    const ch = runes[i].ch;
    if (ch === '*' || ch === '+') refuse(pattern, i + 1, `flag '${ch}' must be preceded by a non-flag`);
    if (ch === ']') refuse(pattern, i + 1, "set-close ']' with no preceding '['");
    const element = parseElement(pattern, runes, i);
    i = element.next;
    let flag = '';
    if (i < runes.length && (runes[i].ch === '*' || runes[i].ch === '+')) {
      flag = runes[i].ch;
      i += 1;
    }
    const last = elements[elements.length - 1];
    if (flag !== '' && last !== undefined && last.flag !== '' && last.key === element.key) {
      if (flag === '+') last.flag = '+';
    } else {
      elements.push({ ...element, flag });
    }
  }
  for (let at = 0; at < elements.length; at += 1) {
    const afterFlagged = at > 0 && elements[at - 1].flag !== '';
    if (elements[at].flag === '*' && (afterFlagged || at === elements.length - 1)) {
      elements[at].flag = '+';
    }
  }
  return elements;
}

// Whether two elements can consume the same rune: a dot intersects anything, even the
// empty set; otherwise their ranges must overlap.
function intersects(a, b) {
  if (a.ranges === null || b.ranges === null) return true;
  return a.ranges.some(([lo, hi]) => b.ranges.some(([lo2, hi2]) => lo <= hi2 && lo2 <= hi));
}

// Whether the element sequences a and b have a string in common, by dynamic programming
// over suffixes: a `*` element may be skipped, and two elements that intersect may
// consume a rune together, a flagged element either staying for another rune or moving
// on. Filled back to front, so every cell it reads is already known.
function common(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(false));
  dp[a.length][b.length] = true;
  for (let j = b.length - 1; j >= 0; j -= 1) dp[a.length][j] = b[j].flag === '*' && dp[a.length][j + 1];
  for (let i = a.length - 1; i >= 0; i -= 1) dp[i][b.length] = a[i].flag === '*' && dp[i + 1][b.length];
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      let ok = (a[i].flag === '*' && dp[i + 1][j]) || (b[j].flag === '*' && dp[i][j + 1]);
      if (!ok && intersects(a[i], b[j])) {
        ok = dp[i + 1][j + 1]
          || (a[i].flag !== '' && dp[i][j + 1])
          || (b[j].flag !== '' && dp[i + 1][j]);
      }
      dp[i][j] = ok;
    }
  }
  return dp[0][0];
}

function globsMatch(pattern1, pattern2) {
  operandOf(NAME, 1, pattern1, 'string');
  operandOf(NAME, 2, pattern2, 'string');
  return common(parsePattern(pattern1), parsePattern(pattern2));
}

defineBuiltin(NAME, { fn: ([pattern1, pattern2]) => globsMatch(pattern1, pattern2) });
