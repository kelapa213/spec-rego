// L052-object-union: object.union merges two objects recursively (where both values are objects they merge, else the
// second's value stands, under the first's key; two equal objects give the first, as it is written); object.union_n merges an array of objects as OPA's
// builtinObjectUnionN does: from the last object to the first, an earlier object adding only what is not there yet,
// merging into nested objects, and a key whose values met a non-object frozen, so each key keeps the spelling of the
// last object that has it.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isObject, keyOf, objectOf } from '../core/value.js';

function merge(a, b) {
  const out = new Map(a.entries().map(([k, v]) => [keyOf(k), [k, v]]));
  for (const [k, v] of b.entries()) {
    const id = keyOf(k);
    const prev = out.get(id);
    out.set(id, [prev ? prev[0] : k, prev && isObject(prev[1]) && isObject(v) ? merge(prev[1], v) : v]);
  }
  return objectOf(out.values());
}

// A merge node: the entries of an object by key id, each {key, value} with a nested object as a node of its own.
class Node {
  constructor(obj) {
    this.entries = new Map(obj.entries().map(([k, v]) => [keyOf(k), { key: k, value: isObject(v) ? new Node(v) : v }]));
  }

  value() {
    return objectOf([...this.entries.values()].map((e) => [e.key, e.value instanceof Node ? e.value.value() : e.value]));
  }
}

// OPA's mergewithOverwriteInPlace: the entries of `obj` added to `node` where absent; where both are objects they
// merge (unless frozen), else the value already there stands and its entry is frozen.
function mergeInto(node, obj, frozen) {
  for (const [k, v] of obj.entries()) {
    const id = keyOf(k);
    const cur = node.entries.get(id);
    if (cur === undefined) node.entries.set(id, { key: k, value: isObject(v) ? new Node(v) : v });
    else if (cur.value instanceof Node && isObject(v)) {
      if (!frozen.has(cur)) mergeInto(cur.value, v, frozen);
    } else frozen.add(cur);
  }
}

function union([a, b], { name }) {
  operandOf(name, 1, a, 'object');
  operandOf(name, 2, b, 'object');
  return equal(a, b) ? a : merge(a, b);
}

function unionN([objects], { name }) {
  operandOf(name, 1, objects, 'array');
  for (const o of objects) if (!isObject(o)) throw operandElementError(name, 1, objects, o, 'object');
  const result = new Node(objectOf());
  const frozen = new Set();
  for (let i = objects.length - 1; i >= 0; i--) mergeInto(result, objects[i], frozen);
  return result.value();
}

defineBuiltin('object.union', { fn: union });
defineBuiltin('object.union_n', { fn: unionN });
