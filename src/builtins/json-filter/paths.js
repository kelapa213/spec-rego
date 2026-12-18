// L062-json-filter + L063-json-remove (G03-json-paths): the one path syntax and path tree both
// builtins read (DESIGN.md "Leaves"). A path is a string of `/`-joined segments or an array of
// segment values; the paths of one call form a tree whose edges are segment values, and each
// builtin walks the target against that tree. OPA v1.23.0 topdown/json.go is the oracle:
//   - a string path's leading slashes are stripped before splitting (`/a` and `//a` are `a`,
//     `/` is the one empty segment); the empty string and the empty array are no path at all and
//     are ignored, while an empty segment elsewhere (`a/`, `a//b`, `[""]`) is a real segment;
//   - an object is walked by its keys, an array by the string of each index (`"0"`, `"1"`, … —
//     so `"01"`, `"-1"` and a numeric segment never index an array), a set by its elements, and
//     a segment matches only a key, index string or element of equal value;
//   - a node where a path ends is terminal: json.filter keeps that subtree whole (even when a
//     longer path also passes through it) and json.remove deletes it whole;
//   - below a non-terminal node, json.filter rebuilds each container from the children the tree
//     names (arrays compact, sets stay sets) and keeps a scalar as it is, while json.remove
//     rebuilds each container without the named children and leaves a scalar as it is.

import { walk as walkAst } from '../../core/ast-walk.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { afterStages } from '../../core/compile.js';
import { CODES, regoError } from '../../core/errors.js';
import { operandError, operandOf, operandTypeError } from '../../core/operands.js';
import { defineBuiltin } from '../../core/registry.js';
import {
  arrayOf, isArray, isObject, isSet, keyOf, objectOf, setOf, typeName,
} from '../../core/value.js';

// One tree node: whether a path ends here, and the child node of each segment value below it.
function node() {
  return { terminal: false, children: new Map() };
}

// The segments of one string path: leading slashes stripped, then split on `/`; the empty
// string is no path. Every other piece, empty or not, is a segment.
function stringSegments(path) {
  if (path === '') return [];
  return path.replace(/^\/+/, '').split('/');
}

// The path tree of `paths` for the builtin `name`, validating OPA's operands in OPA's order:
// the target object first, then the paths container, then each path in iteration order (a
// set's compare() order, an array's own order). A path that is neither a string nor an array
// of segments is the eval_type_error OPA writes for it, letter for letter.
function pathTree(name, target, paths) {
  operandOf(name, 1, target, 'object');
  if (!isSet(paths) && !isArray(paths)) throw operandTypeError(name, 2, paths, 'set', 'array');
  const root = node();
  for (const path of isArray(paths) ? paths : paths.values()) {
    let segments;
    if (typeof path === 'string') segments = stringSegments(path);
    else if (isArray(path)) segments = path;
    else {
      throw operandError(
        name,
        2,
        `must be one of {set, array} containing string paths or array of path segments but got ${typeName(path)}`,
      );
    }
    let at = root;
    for (const segment of segments) {
      const key = keyOf(segment);
      if (!at.children.has(key)) at.children.set(key, node());
      at = at.children.get(key);
    }
    if (segments.length > 0) at.terminal = true;
  }
  return root;
}

// The [name, entry] children of a container, named as the tree names them: an object's keys,
// an array's index strings, a set's elements. Null for a scalar.
function namedChildren(value) {
  if (isObject(value)) return value.entries();
  if (isArray(value)) return value.map((entry, index) => [String(index), entry]);
  if (isSet(value)) return value.values().map((entry) => [entry, entry]);
  return null;
}

// The same kind of container as `value`, rebuilt from the kept [name, entry] pairs.
function rebuilt(value, pairs) {
  if (isObject(value)) return objectOf(pairs);
  const entries = pairs.map((pair) => pair[1]);
  return isArray(value) ? arrayOf(entries) : setOf(entries);
}

/**
 * `value` walked against the tree node `at`. With `keepNamed` (json.filter) a terminal node
 * keeps the value whole and a container is rebuilt from just the children the tree names;
 * without it (json.remove) a container is rebuilt without the children the tree names
 * terminally, the rest recursed into — the root node is never terminal, an empty path having
 * been ignored. Either way a scalar is returned as it is, however deep the paths below it run,
 * an array's survivors compact in index order, and a set stays a set (replacements that
 * become equal becoming one element).
 */
function walk(value, at, keepNamed) {
  if (keepNamed && at.terminal) return value;
  const children = namedChildren(value);
  if (children === null) return value;
  const pairs = [];
  for (const [name, entry] of children) {
    const child = at.children.get(keyOf(name));
    if (child === undefined) {
      if (!keepNamed) pairs.push([name, entry]);
    } else if (keepNamed || !child.terminal) {
      pairs.push([name, walk(entry, child, keepNamed)]);
    }
  }
  return rebuilt(value, pairs);
}

/** Registers json.filter (`keepNamed`) or json.remove under `name`. */
export function defineJsonPaths(name, keepNamed) {
  defineBuiltin(name, {
    fn: ([target, paths]) => walk(target, pathTree(name, target, paths), keepNamed),
  });
}

// Static refusal (OPA's type checker, rego_type_error before evaluation): the target must
// face as an object; the paths as an array/set whose literal elements face as string or
// array (segments inside an array path are any). The core's call check sees only
// scalar/call evidence at the top, so composite literals are judged here.

const TERM_KIND = { ArrayTerm: 'array', ArrayCompr: 'array', SetTerm: 'set', SetCompr: 'set',
  ObjectTerm: 'object', ObjectCompr: 'object', Template: 'string' };
function faceKind(term) {
  if (term?.kind === 'Scalar') return typeName(term.value);
  if (term?.kind === 'Call' && term.target?.kind === 'builtin') {
    const r = catalogueEntry(term.target.name)?.decl.result;
    return r && r.kind !== 'any' ? r.kind : null;
  }
  return TERM_KIND[term?.kind] ?? null;
}

function pathsFaceBad(call) {
  const [target, paths] = call.args;
  const tk = faceKind(target);
  if (tk !== null && tk !== 'object') return true;
  const pk = faceKind(paths);
  if (pk !== null && pk !== 'array' && pk !== 'set') return true;
  if (paths?.kind === 'ArrayTerm' || paths?.kind === 'SetTerm') {
    for (const item of paths.items) {
      const ik = faceKind(item);
      if (ik !== null && ik !== 'string' && ik !== 'array') return true;
    }
  }
  return false;
}

afterStages((program) => {
  walkAst([...program.modules, ...program.query], (node) => {
    if (node.kind !== 'Call' || node.target?.kind !== 'builtin') return;
    if (!['json.filter', 'json.remove'].includes(node.target.name)) return;
    if (pathsFaceBad(node)) throw regoError(CODES.type, `${node.target.name}: invalid argument(s)`);
  });
});
