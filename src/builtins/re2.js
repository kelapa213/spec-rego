// L073-re2: The RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match,
// regex.is_valid. Its row is in DESIGN.md "Leaves". The parser (re2/parse.js, re2/items.js)
// accepts exactly the syntax Go's regexp.Compile accepts and refuses the rest in Go's words;
// the Pike VM (re2/vm.js) matches leftmost-first in linear time. regex.is_valid answers
// false for a non-string operand and for a pattern Go refuses, never an error (probed: a
// number, null, an array all answer false, strict or not); regex.match checks both operands
// are strings, then a refused pattern is a builtin error carrying Go's parse message.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { parseRegex } from './re2/parse.js';
import { compileProgram } from './re2/vm.js';

// Compiled patterns, kept as OPA keeps them; a refused pattern is not cached.
const cache = new Map();

/**
 * compileRegex(pattern): the compiled RE2 program of `pattern` ({exec(text, from),
 * captures, names}; exec answers null or {index, end, groups, names} for the leftmost-first
 * match at or after string index `from`), or a RegoError of Go's parse message
 * (`error parsing regexp: ...`, eval_builtin_error) for a pattern Go refuses.
 */
export function compileRegex(pattern) {
  let program = cache.get(pattern);
  if (program === undefined) {
    program = compileProgram(parseRegex(pattern));
    if (cache.size >= 256) cache.clear();
    cache.set(pattern, program);
  }
  return program;
}

// regex.match(pattern, text): whether the pattern matches anywhere in the text.
function match(pattern, text) {
  operandOf('regex.match', 1, pattern, 'string');
  operandOf('regex.match', 2, text, 'string');
  let program;
  try {
    program = compileRegex(pattern);
  } catch (err) {
    throw builtinError('regex.match', err.message);
  }
  return program.exec(text) !== null;
}

// regex.is_valid(pattern): whether Go's regexp.Compile accepts the pattern; a non-string
// operand is simply not a valid pattern.
function isValid(pattern) {
  if (typeof pattern !== 'string') return false;
  try {
    compileRegex(pattern);
    return true;
  } catch {
    return false;
  }
}

defineBuiltin('regex.match', { fn: ([pattern, text]) => match(pattern, text) });
defineBuiltin('regex.is_valid', { fn: ([pattern]) => isValid(pattern) });
