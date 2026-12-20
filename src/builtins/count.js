// L043-count: count over arrays, objects, sets and strings (DESIGN.md "Leaves"). OPA's count
// (topdown/builtins.go: builtinCount) answers the number of elements of an array, object or set, and
// for a string the number of Unicode code points (Go's utf8.RuneCountInString), so a character
// outside the BMP counts once, not as its two UTF-16 code units. Any other operand is OPA's
// eval_type_error naming the four types, thrown always; whether it stops the query or leaves the
// call undefined is the evaluator's strict switch (DESIGN.md "Builtin errors").
//
// L005-eval answers count inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap
// until this leaf lands, counting a string by UTF-16 units and leaving a wrong-typed operand
// undefined. Registering the table entry alone would never be reached, so this module also retires
// count from SIMPLE_BUILTINS, as L015-compare does for its six names: from then on the evaluator's
// builtin-table path (output argument, strict errors and all) calls the function below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

function count([value]) {
  operandOf('count', 1, value, 'array', 'object', 'set', 'string');
  if (isString(value)) return num(BigInt([...value].length));
  if (isArray(value)) return num(BigInt(value.length));
  return num(BigInt(value.size));
}

defineBuiltin('count', { fn: count });
