// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space. Its row is in DESIGN.md
// "Leaves".
//
// OPA's six are Go's strings.Trim, TrimLeft, TrimRight, TrimPrefix, TrimSuffix and TrimSpace. The first three
// take a cutset: a set of runes, not a substring, so every leading (or trailing) rune that is in the cutset goes,
// in any order and any number of times; an empty cutset cuts nothing. trim_prefix and trim_suffix take the
// opposite reading: one exact affix, removed once when the string has it and left alone when it does not.
// trim_space cuts by Go's unicode.IsSpace, whose whole set is SPACE below: the Latin-1 spaces '\t', '\n', '\v',
// '\f', '\r', ' ', U+0085 and U+00A0, and the Unicode White_Space runes beyond them. It is not JavaScript's \s or
// trim, which also take U+FEFF, and it does not take U+200B (zero width space) or U+180E.
//
// A string here is well-formed (DESIGN.md "Values"), so spreading it gives its code points, Go's runes, and a
// cutset spread the same way is the set of runes Go builds. No invalid rune can occur, so Go's U+FFFD reading of
// invalid UTF-8 never arises. An affix is matched whole: both strings well-formed, a prefix match in code units
// is a prefix match in code points, and slicing by its length cuts on a code point boundary.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

/** Go's unicode.IsSpace, whole: 25 code points. */
const SPACE = new Set([
  '\u0009', '\u000a', '\u000b', '\u000c', '\u000d', '\u0020', '\u0085', '\u00a0', '\u1680',
  '\u2000', '\u2001', '\u2002', '\u2003', '\u2004', '\u2005', '\u2006', '\u2007', '\u2008',
  '\u2009', '\u200a', '\u2028', '\u2029', '\u202f', '\u205f', '\u3000',
]);

/** The two string operands of `name`, checked in OPA's order: operand 1 first, then operand 2. */
function twoStrings(name, args) {
  return [operandOf(name, 1, args[0], 'string'), operandOf(name, 2, args[1], 'string')];
}

/** `s` with every leading code point `cut` takes removed when `left`, and every trailing one when `right`. */
function trimEnds(s, cut, left, right) {
  const points = [...s];
  let start = 0;
  let end = points.length;
  while (left && start < end && cut(points[start])) start += 1;
  while (right && end > start && cut(points[end - 1])) end -= 1;
  return points.slice(start, end).join('');
}

/** A cutset trim: trim (both ends), trim_left, trim_right, by the runes of the second operand. */
function cutsetTrim(name, left, right) {
  return (args) => {
    const [s, cutset] = twoStrings(name, args);
    const cut = new Set(cutset);
    return trimEnds(s, (point) => cut.has(point), left, right);
  };
}

/** An affix trim: trim_prefix or trim_suffix, one exact affix removed once when present. */
function affixTrim(name, prefix) {
  return (args) => {
    const [s, affix] = twoStrings(name, args);
    if (prefix) return s.startsWith(affix) ? s.slice(affix.length) : s;
    return s.endsWith(affix) ? s.slice(0, s.length - affix.length) : s;
  };
}

defineBuiltin('trim', { fn: cutsetTrim('trim', true, true) });
defineBuiltin('trim_left', { fn: cutsetTrim('trim_left', true, false) });
defineBuiltin('trim_right', { fn: cutsetTrim('trim_right', false, true) });
defineBuiltin('trim_prefix', { fn: affixTrim('trim_prefix', true) });
defineBuiltin('trim_suffix', { fn: affixTrim('trim_suffix', false) });
defineBuiltin('trim_space', {
  fn: (args) => trimEnds(operandOf('trim_space', 1, args[0], 'string'), (point) => SPACE.has(point), true, true),
});
