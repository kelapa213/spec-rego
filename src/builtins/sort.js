// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's sort (topdown/builtins.go: builtinSort) answers an array of the elements of an array or a set in
// OPA's total order of values (ast.Compare: null < boolean < number < string < array < object < set, then
// within the type), which is core/value.js's compare(). Duplicates in an array are kept, in their original
// relative order when they compare equal (sort([3.50, 3.5]) keeps both spellings in that order), so the
// sort is the stable Array.prototype.sort over a copy. A set's elements already iterate in compare()
// order; sorting them again is the same array. Any other operand is the eval_type_error
// `sort: operand 1 must be one of {set, array} but got <type>`, in that order of the types.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray } from '../core/value.js';

defineBuiltin('sort', {
  fn: ([value]) => {
    operandOf('sort', 1, value, 'set', 'array');
    const elements = isArray(value) ? [...value] : [...value.values()];
    elements.sort(compare);
    return arrayOf(elements);
  },
});
