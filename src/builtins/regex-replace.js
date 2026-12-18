// L076-regex-replace: regex.replace with Go's `$1` and `${name}` expansion.
// Its row is in DESIGN.md "Leaves". OPA v1.23.0 hands it to Go's regexp
// ReplaceAllString, probed against the binary: every match of the shared
// walk (regex-split/walk.js) is replaced by the expansion of the replacement
// for that match, the text between matches kept as it stands, so `x*` on
// "ab" with "-" is "-a-b-" and `a*` on "baa" is "-b-".
//
// The expansion is Go's Expand. `$$` is a literal `$`. Otherwise a `$` opens
// a reference whose name is the longest run of letters, digits and `_`
// (Unicode letters and decimal digits, so `$éx` is the name "éx"), either
// bare (`$1`, `$name`) or braced (`${1}`, `${name}`); `$1x` is the name "1x",
// never group 1 then "x". A name that is a plain decimal number with no
// leading zero (`0`, `1`, `10`) is that group, group 0 the whole match; a
// group out of range or one that did not take part expands to "", and there
// is no fall-back to a group of that name (`$10` with two groups is "" even
// when group 1 is named "10"). Any other name, a leading-zero number
// included (`$01` finds a group named "01"), is the first group of that name
// that took part, or "" when there is none: duplicate names answer with the
// first participating one. A `$` that opens no reference -- at the end of
// the replacement, before a character that cannot start a name (`$-`), or a
// braced form with an empty name or no closing brace (`${}`, `${1`) -- is a
// literal `$` and scanning resumes after it alone. Operands are checked in
// order, text, pattern, replacement, all strings, before the pattern is
// compiled; a refused pattern is the builtin error of walk.js's programOf.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { allMatches, programOf } from './regex-split/walk.js';

// A character that may stand in a reference name: a Unicode letter, a Unicode
// decimal digit, or `_`, as Go's Expand reads a name.
const NAME_CHAR = /[\p{L}\p{Nd}_]/u;

// A name that is a group number: decimal, no leading zero but zero itself.
const GROUP_NUMBER = /^(?:0|[1-9][0-9]*)$/;

// The reference a `$` at `at` in `replacement` opens, {name, end} with end
// just past it, or null when it opens none (the `$` is then literal).
function referenceAt(replacement, at) {
  let i = at + 1;
  const braced = replacement[i] === '{';
  if (braced) i += 1;
  const start = i;
  while (i < replacement.length) {
    const ch = String.fromCodePoint(replacement.codePointAt(i));
    if (!NAME_CHAR.test(ch)) break;
    i += ch.length;
  }
  if (i === start) return null;
  const name = replacement.slice(start, i);
  if (braced) {
    if (replacement[i] !== '}') return null;
    i += 1;
  }
  return { name, end: i };
}

// What the reference `name` expands to for `match` (see the header).
function groupText(name, match) {
  if (GROUP_NUMBER.test(name)) {
    const group = match.groups[Number(name)];
    return group === undefined || group === null ? '' : group;
  }
  for (let index = 1; index < match.groups.length; index += 1) {
    if (match.names[index] === name && match.groups[index] !== null) return match.groups[index];
  }
  return '';
}

// `replacement` expanded for `match`, Go's Expand (see the header).
function expand(replacement, match) {
  let out = '';
  let i = 0;
  while (i < replacement.length) {
    if (replacement[i] !== '$') {
      out += replacement[i];
      i += 1;
    } else if (replacement[i + 1] === '$') {
      out += '$';
      i += 2;
    } else {
      const reference = referenceAt(replacement, i);
      if (reference === null) {
        out += '$';
        i += 1;
      } else {
        out += groupText(reference.name, match);
        i = reference.end;
      }
    }
  }
  return out;
}

// regex.replace(text, pattern, replacement): text with every match of
// pattern replaced by replacement expanded for that match.
function replace(text, pattern, replacement) {
  operandOf('regex.replace', 1, text, 'string');
  operandOf('regex.replace', 2, pattern, 'string');
  operandOf('regex.replace', 3, replacement, 'string');
  const program = programOf('regex.replace', pattern);
  let out = '';
  let beg = 0;
  for (const match of allMatches(program, text)) {
    out += text.slice(beg, match.index) + expand(replacement, match);
    beg = match.end;
  }
  return out + text.slice(beg);
}

defineBuiltin('regex.replace', { fn: ([text, pattern, replacement]) => replace(text, pattern, replacement) });
