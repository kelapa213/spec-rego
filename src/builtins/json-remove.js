// L063-json-remove: json.remove. Its row is in DESIGN.md "Leaves"; built with json.filter as the group G03 (one path
// syntax, one path tree: json-filter/paths.js).
//
// As OPA v1.23.0 (topdown/json.go builtinJSONRemove, jsonRemove): the object less what the paths reach, walked against
// the path tree: a null leaf drops the value under it; an object, a set (its elements as keys) and an array (indexes
// as the string keys "0", "1", ...) keep every member the tree has nothing for, walking on into the ones it has.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, objectOf, setOf } from '../core/value.js';
import { pathTree, pathsOf } from './json-filter/paths.js';

const DROP = Symbol('drop');

// jsonRemove(a, b): the value less the tree `b` (undefined: nothing to remove; null: remove it all).
function removed(value, tree) {
  if (tree === undefined || !isObject(tree)) return tree === null ? DROP : value;
  const keep = (v, sub) => removed(v, sub);
  if (isObject(value)) {
    const pairs = value.entries().map(([k, v]) => [k, keep(v, tree.has(k) ? tree.get(k) : undefined)]);
    return objectOf(pairs.filter(([, v]) => v !== DROP));
  }
  if (isSet(value)) {
    return setOf(value.values().map((t) => keep(t, tree.has(t) ? tree.get(t) : undefined)).filter((v) => v !== DROP));
  }
  if (isArray(value)) {
    const items = value.map((v, i) => keep(v, tree.has(String(i)) ? tree.get(String(i)) : undefined));
    return arrayOf(items.filter((v) => v !== DROP));
  }
  return value;
}

function jsonRemove([object, paths], { name }) {
  const obj = operandOf(name, 1, object, 'object');
  return removed(obj, pathTree(pathsOf(name, paths)));
}

defineBuiltin('json.remove', { fn: jsonRemove });
