// L074-regex-find: regex.find_n, regex.find_all_string_submatch_n. Its row is in
// DESIGN.md "Leaves". Both are Go's FindAllString / FindAllStringSubmatch over the
// L073 RE2 engine (compileRegex), probed against opa v1.23.0 (strict and not; a
// builtin always throws and the evaluator decides what the error does):
//
// Operands are checked in order 1, 2, 3 before the pattern is compiled, and the
// pattern is compiled even when n is 0: pattern and value must be strings, n a
// number ("<name>: operand <pos> must be <type> but got <type>"), n an integer in
// OPA's reading of the number's text -- an integer text within int64 stands
// (9223372036854775807 and -9223372036854775808 included, one past either end
// refused); a decimal text stands only when its exact value is a whole number
// below 1e17 in magnitude (2.0, -2.0, 0.0 and 99999999999999999.0 stand,
// 100000000000000000.0 and 1.5 refused); an exponent text is always refused (1e2,
// 0e0). A refused n is "operand 3 must be integer number but got floating-point
// number". A pattern Go refuses is eval_builtin_error "<name>: error parsing
// regexp: <Go's message>", as regex.match's.
//
// n counts matches: 0 is [], any negative n is all of them, a positive n at most
// n, and more than the match count is all of them. No match is [], never null.
// Matches are Go's allMatches walk: leftmost-first, non-overlapping, the search
// resuming at the previous match's end; an empty match is taken unless it sits
// exactly at the previous match's end (".*" on "ab" is ["ab"], not ["ab", ""]),
// and after an empty match, taken or refused, the search advances one code point
// ("a*" on "baa" is ["", "aa"]; "x*" on "ab" is ["", "", ""]; "a*|b" on "aab" is
// ["aa", ""], the refused empty at 2 stepping over the b). Assertions (^, $, \b,
// (?m:...)...) see the whole text wherever the search resumed. Unicode counts
// code points: "." on "aé😀b" is ["a", "é", "😀", "b"].
//
// find_n answers the whole matches; find_all_string_submatch_n answers, per match,
// [whole, group 1, ...] with a group that did not take part as "" -- the same ""
// as a group that matched empty ("(a)|(b)" on "ab" is [["a", "a", ""], ["b", "",
// "b"]]; "(a*)" on "b" is [["", ""], ["", ""]]). Named groups answer in group
// order like any other; the names do not appear.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { compileRegex } from './re2.js';

const INT64_MIN = -9223372036854775808n;
const INT64_MAX = 9223372036854775807n;

// n as a match limit: 0 for none, -1 for all (any negative n), else the count,
// capped at a magnitude no text reaches. Throws OPA's integer error (see header).
function limitOf(name, n) {
  operandOf(name, 3, n, 'number');
  const decimal = /^(-?)([0-9]+)\.0+$/.exec(n.text);
  if (decimal !== null) {
    const digits = decimal[2].replace(/^0+/, '');
    if (digits.length <= 17) return signedLimit(decimal[1] === '-', digits);
  } else if (/^-?[0-9]+$/.test(n.text)) {
    const value = BigInt(n.text);
    if (value >= INT64_MIN && value <= INT64_MAX) {
      return signedLimit(value < 0n, (value < 0n ? -value : value).toString());
    }
  }
  throw operandError(name, 3, 'must be integer number but got floating-point number');
}

function signedLimit(negative, digits) {
  if (digits === '' || digits === '0') return 0;
  if (negative) return -1;
  return digits.length > 15 ? Infinity : Number(digits);
}

// The matches of the program in the text, at most limit of them (-1: all), in
// Go's allMatches walk (see the header).
function allMatches(program, text, limit) {
  const found = [];
  let pos = 0;
  let prevEnd = -1;
  while (pos <= text.length && (limit < 0 || found.length < limit)) {
    const match = program.exec(text, pos);
    if (match === null) break;
    if (match.index === match.end) {
      if (match.index !== prevEnd) found.push(match);
      pos = match.end + (match.end < text.length ? String.fromCodePoint(text.codePointAt(match.end)).length : 1);
    } else {
      found.push(match);
      pos = match.end;
    }
    prevEnd = match.end;
  }
  return found;
}

// The shared body: operands in order, then compile (even for n = 0), then the
// walk; shape turns one match into its answer value.
function find(name, pattern, text, n, shape) {
  operandOf(name, 1, pattern, 'string');
  operandOf(name, 2, text, 'string');
  const limit = limitOf(name, n);
  let program;
  try {
    program = compileRegex(pattern);
  } catch (err) {
    throw builtinError(name, err.message);
  }
  if (limit === 0) return arrayOf([]);
  return arrayOf(allMatches(program, text, limit).map(shape));
}

defineBuiltin('regex.find_n', {
  fn: ([pattern, text, n]) => find('regex.find_n', pattern, text, n, (match) => match.groups[0]),
});
defineBuiltin('regex.find_all_string_submatch_n', {
  fn: ([pattern, text, n]) => find(
    'regex.find_all_string_submatch_n', pattern, text, n,
    (match) => arrayOf(match.groups.map((group) => group ?? '')),
  ),
});
