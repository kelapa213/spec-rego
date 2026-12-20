// L049-sets: set intersection (&) and union (|), and their set-of-sets forms.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, setOf } from '../core/value.js';

function setOperands(args, name) {
  const first = operandOf(name, 1, args[0], 'set');
  if (args.length === 2) return [first, operandOf(name, 2, args[1], 'set')];

  // OPA checks each member of the outer set as operand 1, in set order.
  for (const member of first) operandOf(name, 1, member, 'set');
  return first.values();
}

// OPA keeps the smaller set's spelling of equal values (1 vs 1.0), taking the left on ties.
function intersect(left, right) {
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  return setOf(small.values().filter((value) => large.has(value)));
}

function intersection(args, { name }) {
  const sets = setOperands(args, name);
  if (sets.length === 0) return EMPTY_SET;
  // Even a single set becomes a plain result, with duplicate variable bindings collapsed.
  if (sets.length === 1) return setOf(sets[0]);
  return sets.reduce(intersect);
}

function* members(sets) {
  for (const set of sets) yield* set;
}

function union(args, { name }) {
  // setOf keeps the first occurrence across all operands in a single pass.
  return setOf(members(setOperands(args, name)));
}

defineBuiltin('and', { fn: intersection });
defineBuiltin('or', { fn: union });
defineBuiltin('intersection', { fn: intersection });
defineBuiltin('union', { fn: union });
