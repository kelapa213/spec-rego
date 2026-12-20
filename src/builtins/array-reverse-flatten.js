// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown array builtins: reverse is the array's elements in the opposite order; flatten splices each
// element that is itself an array into the result, one level only -- an array nested inside such an element,
// and every set, object or scalar element, stands as it is. Elements are shared, never copied or changed: the
// result is a new frozen array of the same values.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

defineBuiltin('array.reverse', {
  fn: ([a]) => arrayOf([...operandOf('array.reverse', 1, a, 'array')].reverse()),
});

defineBuiltin('array.flatten', {
  fn: ([a]) => arrayOf(operandOf('array.flatten', 1, a, 'array').flatMap((v) => (isArray(v) ? v : [v]))),
});
