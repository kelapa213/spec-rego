// L068-walk: walk: every [path, value] of a document, as a relation.
//
// Walks a Rego value depth-first in pre-order (root [[], x] first), descending into arrays
// (indices 0..n-1), objects (entries in OPA's compare() order), and sets (elements in compare()
// order, where each element is both path segment and child value). Built iteratively with an
// explicit stack so deeply nested documents never overflow the JS call stack.

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

function pushChildren(stack, path, value) {
  if (isArray(value)) {
    for (let i = value.length - 1; i >= 0; i -= 1) {
      stack.push([[...path, num(BigInt(i))], value[i]]);
    }
    return;
  }
  if (isObject(value)) {
    const entries = value.entries();
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      stack.push([[...path, entries[i][0]], entries[i][1]]);
    }
    return;
  }
  if (isSet(value)) {
    const items = value.values();
    for (let i = items.length - 1; i >= 0; i -= 1) {
      stack.push([[...path, items[i]], items[i]]);
    }
  }
}

function* walkRelation([root]) {
  const stack = [[[], root]];
  while (stack.length > 0) {
    const [path, value] = stack.pop();
    yield arrayOf([arrayOf(path), value]);
    pushChildren(stack, path, value);
  }
}

defineBuiltin('walk', { relation: walkRelation });
