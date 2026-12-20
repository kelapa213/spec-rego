// L062-json-filter: json.filter. Its row is in DESIGN.md "Leaves"; built with json.remove as the group G03 (one path
// syntax, one path tree: json-filter/paths.js).
//
// As OPA v1.23.0 (topdown/json.go builtinJSONFilter, ast's filterObject): the object keeps only what the paths reach,
// walked against the path tree: an object keeps the keys both have (the smaller one walked, sorted), an array the
// elements whose index is a string key of the tree ("0", not 0), a set the elements that are keys; a null leaf keeps
// the whole value under it, and a scalar stays as it is.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, objectOf, setOf } from '../core/value.js';
import { pathTree, pathsOf } from './json-filter/paths.js';

function filtered(value, filter) {
  if (filter === null) return value;
  if (isArray(value)) {
    const kept = [];
    value.forEach((v, i) => {
      if (filter.has(String(i))) kept.push(filtered(v, filter.get(String(i))));
    });
    return arrayOf(kept);
  }
  if (isSet(value)) return setOf(value.values().filter((t) => filter.has(t)).map((t) => filtered(t, filter.get(t))));
  if (!isObject(value)) return value;
  const walked = value.size < filter.size ? value.keys() : filter.keys();
  const keys = walked.filter((k) => value.has(k) && filter.has(k));
  return objectOf(keys.map((k) => [k, filtered(value.get(k), filter.get(k))]));
}

function jsonFilter([object, paths], { name }) {
  const obj = operandOf(name, 1, object, 'object');
  return filtered(obj, pathTree(pathsOf(name, paths)));
}

defineBuiltin('json.filter', { fn: jsonFilter });
