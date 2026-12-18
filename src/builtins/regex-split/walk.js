// G05-regex-edit: the one walk over the matches that regex.split (L075) and
// regex.replace (L076) share, Go's regexp allMatches as OPA v1.23.0 runs it,
// probed against the binary. The matches are the non-overlapping leftmost-first
// matches, empty ones included: after a non-empty match the search resumes at
// its end; after an empty match it resumes one code point past where that
// search began (not past the match, which may lie ahead of the search, as `$`
// does), and an empty match at the very end of the previous match is refused,
// so `a*` on "baa" matches "" at 0 and "aa" at 1..3 but not "" at 3, while
// `x*` on "ab" matches "" at 0, 1 and 2. Assertions see the whole text
// wherever the search resumes (the RE2 engine's exec contract), so `^` matches
// only at 0 and `(?m)^` after each newline. The walk always advances, so it
// ends on every input.

import { builtinError } from '../../core/operands.js';
import { compileRegex } from '../re2.js';

/**
 * The compiled program of `pattern` for the builtin `name`, or that builtin's
 * error carrying Go's parse message (`<name>: error parsing regexp: ...`).
 * Callers check every operand's type first: OPA reports a wrong operand type
 * before a refused pattern (regex.replace("x", "[", 1) is operand 3's error).
 */
export function programOf(name, pattern) {
  try {
    return compileRegex(pattern);
  } catch (err) {
    throw builtinError(name, err.message);
  }
}

// The width in string indices of the code point at `at` (a lone surrogate is
// one index, the U+FFFD the engine reads it as), or 0 at the end of the text.
function widthAt(text, at) {
  if (at >= text.length) return 0;
  return text.codePointAt(at) > 0xffff ? 2 : 1;
}

/**
 * Every accepted match of `program` in `text`, in order, each the engine's
 * {index, end, groups, names} (groups[0] the whole match, a group that did not
 * take part null, names aligned with groups).
 */
export function allMatches(program, text) {
  const matches = [];
  let pos = 0;
  let prevMatchEnd = -1;
  while (pos <= text.length) {
    const match = program.exec(text, pos);
    if (match === null) break;
    let accept = true;
    if (match.index === match.end) {
      if (match.index === prevMatchEnd) accept = false;
      const width = widthAt(text, pos);
      pos = width > 0 ? pos + width : text.length + 1;
    } else {
      pos = match.end;
    }
    prevMatchEnd = match.end;
    if (accept) matches.push(match);
  }
  return matches;
}
