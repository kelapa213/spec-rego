// L075-regex-split: regex.split. Its row is in DESIGN.md "Leaves". OPA
// v1.23.0 hands it to Go's regexp Split with no limit, probed against the
// binary: the pieces of the text between the matches of the shared walk
// (regex-split/walk.js), with Go's two quirks at the edges. A match that ends
// at 0 cuts no piece before it, so `^` and `x*` on "ab" split to ["ab"] and
// ["a", "b"], never a leading ""; and a final piece is kept only when the
// last match does not end at the end of the text, so `$` on "ab" is ["ab"]
// while `a*` on "baa" (matches "" at 0, "aa" at 1..3) is ["b", ""] and `,+`
// on ",a,,b," is ["", "a", "b", ""]. An empty text is [""] for every
// non-empty pattern, matching or not (`^[a-z]+$` on "" is [""]), and [] for
// the empty pattern; the empty pattern on "abc" is ["a", "b", "c"], one piece
// per code point. Captures take no part in the pieces. Operands are checked
// in order, pattern then text, both strings, before the pattern is compiled;
// a refused pattern is the builtin error of walk.js's programOf.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { allMatches, programOf } from './regex-split/walk.js';

// regex.split(pattern, text): the pieces of text between pattern's matches.
function split(pattern, text) {
  operandOf('regex.split', 1, pattern, 'string');
  operandOf('regex.split', 2, text, 'string');
  const program = programOf('regex.split', pattern);
  if (pattern.length > 0 && text.length === 0) return arrayOf(['']);
  const pieces = [];
  let beg = 0;
  let end = 0;
  for (const match of allMatches(program, text)) {
    end = match.index;
    if (match.end !== 0) pieces.push(text.slice(beg, end));
    beg = match.end;
  }
  if (end !== text.length) pieces.push(text.slice(beg));
  return arrayOf(pieces);
}

defineBuiltin('regex.split', { fn: ([pattern, text]) => split(pattern, text) });
