// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/aggregates.go builtinMax and builtinMin: the greatest or least element of an array or a set in
// OPA's order (ast.Compare, core/value.js compare()), undefined for an empty one. Each walks the elements in order
// and replaces its candidate whenever the next element is at least as great (max, `<= 0`) or at most as small (min,
// `>= 0`), so of equal elements spelled differently (`1` and `1.0`) the last one stands. Any other operand is
// `<name>: operand 1 must be one of {set, array} but got <type>` (eval_type_error).

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare } from '../core/value.js';

/** The builtin keeping the last element `x` for which `better(compare(candidate, x))` holds. */
function extreme(better) {
  return ([xs], { name }) => {
    operandOf(name, 1, xs, 'set', 'array');
    let best;
    for (const x of xs) if (best === undefined || better(compare(best, x))) best = x;
    return best;
  };
}

defineBuiltin('max', { fn: extreme((c) => c <= 0) });
defineBuiltin('min', { fn: extreme((c) => c >= 0) });
