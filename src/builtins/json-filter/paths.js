// The one path syntax and path tree of json.filter and json.remove (G03; OPA v1.23.0 topdown/json.go parsePath,
// getJSONPaths, pathsToObject): a path is a `/`-separated string (leading slashes dropped, ~1 for `/` and ~0 for `~`,
// every segment a string; "" the empty path) or an array of segments of any value; the paths, an array (in order) or
// a set (sorted), merge into a tree whose leaves are null, a shorter path covering the longer ones under it.

import { operandError, operandTypeError } from '../../core/operands.js';
import { isArray, isSet, isString, keyOf, objectOf, typeName } from '../../core/value.js';

// parsePath: the segments of a path of operand 2 of the builtin `name`.
function segmentsOf(name, path) {
  if (isString(path)) {
    if (path === '') return [];
    return path
      .replace(/^\/+/, '')
      .split('/')
      .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
  }
  if (isArray(path)) return [...path];
  const want = 'must be one of {set, array} containing string paths or array of path segments';
  throw operandError(name, 2, `${want} but got ${typeName(path)}`);
}

/** getJSONPaths: the segments of every path of operand 2 of the builtin `name`. */
export function pathsOf(name, paths) {
  let items;
  if (isArray(paths)) items = paths;
  else if (isSet(paths)) items = paths.values();
  else throw operandTypeError(name, 2, paths, 'set', 'array');
  return items.map((path) => segmentsOf(name, path));
}

// A node of the tree: Map of key id to [key, child]; a child is null (covered whole) or another node.
function insertPath(root, path) {
  let node = root;
  for (let i = 0; i < path.length - 1; i++) {
    const id = keyOf(path[i]);
    const child = node.get(id);
    if (child === undefined) {
      const next = new Map();
      node.set(id, [path[i], next]);
      node = next;
    } else if (child[1] === null) return;
    else node = child[1];
  }
  node.set(keyOf(path[path.length - 1]), [path[path.length - 1], null]);
}

// The tree as Rego values: an object of objects with null leaves.
function treeValue(node) {
  return objectOf([...node.values()].map(([k, child]) => [k, child === null ? null : treeValue(child)]));
}

/** pathsToObject: the path tree of the paths (empty paths skipped) as an object, null at each covered path. */
export function pathTree(paths) {
  const root = new Map();
  for (const path of paths) if (path.length > 0) insertPath(root, path);
  return treeValue(root);
}
