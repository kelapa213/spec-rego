// L059-search: contains, indexof, indexof_n, strings.count (code point indices). Its row is in DESIGN.md
// "Leaves".
//
// OPA's string search builtins (topdown/builtins.go: builtinContains, builtinIndexOf, builtinIndexOfN and
// strings.count) report positions in Unicode code points, not bytes or UTF-16 code units, so the search runs
// over the code points of both operands. contains answers whether the needle occurs at all (the empty needle
// always does); indexof answers the first position, or -1 when the needle does not occur; indexof_n answers
// every position, overlapping occurrences included ("aaa" / "aa" is [0, 1]), or the empty array. An empty
// needle is an eval_builtin_error for indexof and indexof_n ("empty search character"). strings.count counts
// non-overlapping occurrences ("aaa" / "aa" is 1), and an empty needle counts one more than the haystack's
// code points, as Go's strings.Count does (count("hello", "") is 6, count("", "") is 1).

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

// The code points of `s`, one string each (a surrogate pair is one element).
const points = (s) => [...s];

// Whether `needle` (code points) occurs in `haystack` (code points) starting at `at`.
function occursAt(haystack, needle, at) {
  for (let i = 0; i < needle.length; i++) {
    if (haystack[at + i] !== needle[i]) return false;
  }
  return true;
}

// Every starting position of `needle` in `haystack`, advancing `step` code points past each match found:
// one for indexof_n (overlaps count), the needle's length for strings.count (they do not). The needle is
// never empty here; each caller settles that case in OPA's own way first.
function positions(haystack, needle, step) {
  const found = [];
  let at = 0;
  while (at + needle.length <= haystack.length) {
    if (occursAt(haystack, needle, at)) {
      found.push(at);
      at += step;
    } else {
      at += 1;
    }
  }
  return found;
}

// The two string operands of a search builtin, checked in OPA's words.
function operands(name, args) {
  return [operandOf(name, 1, args[0], 'string'), operandOf(name, 2, args[1], 'string')];
}

// indexof and indexof_n refuse an empty needle; the error is the builtin's own, fatal only under strict.
function searchable(name, args) {
  const [haystack, needle] = operands(name, args);
  if (needle === '') throw builtinError(name, 'empty search character');
  return [points(haystack), points(needle)];
}

defineBuiltin('contains', {
  fn: (args, { name }) => {
    const [haystack, needle] = operands(name, args);
    return haystack.includes(needle);
  },
});

defineBuiltin('indexof', {
  fn: (args, { name }) => {
    const [haystack, needle] = searchable(name, args);
    const found = positions(haystack, needle, 1);
    return num(found.length === 0 ? -1 : found[0]);
  },
});

defineBuiltin('indexof_n', {
  fn: (args, { name }) => {
    const [haystack, needle] = searchable(name, args);
    return arrayOf(positions(haystack, needle, 1).map((at) => num(at)));
  },
});

defineBuiltin('strings.count', {
  fn: (args, { name }) => {
    const [haystack, needle] = operands(name, args);
    const hay = points(haystack);
    if (needle === '') return num(hay.length + 1);
    const ndl = points(needle);
    return num(positions(hay, ndl, ndl.length).length);
  },
});
