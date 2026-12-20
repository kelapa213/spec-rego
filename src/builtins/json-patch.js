// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included) and json.pointer_escape, as OPA v1.23.0's
// topdown/json.go has them. The operations run in order over one tree of pending edits (json-patch/edit-tree.js), so
// an operation sees the ones before it, and the first that fails is the call's error (eval_builtin_error); a path that
// is neither a string nor an array is an operand error. The patched value is the tree rendered at the end.

import { equal, isObject, typeName } from '../core/value.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { EditNode } from './json-patch/edit-tree.js';
import { patchError } from './json-patch/slots.js';

const PATCH = 'json.patch';

// A JSON pointer ("/a/b", leading slashes dropped, "~1" then "~0" unescaped) or an array of segments.
function segments(path) {
  if (Array.isArray(path)) return path;
  if (typeof path !== 'string') {
    const why = 'must be one of {set, array} containing string paths or array of path segments but got';
    throw operandError(PATCH, 2, `${why} ${typeName(path)}`);
  }
  if (path === '') return [];
  return path.replace(/^\/+/, '').split('/').map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
}

function required(operation, attribute) {
  const v = operation.get(attribute);
  if (v === undefined) throw patchError(`missing required attribute '${attribute}'`);
  return v;
}

const all = (path) => [path, 0, path.length];
const parent = (path) => [path, 0, path.length - 1];

function insertAt(tree, path, value) {
  if (value === undefined) throw patchError('cannot insert nil value into EditTree');
  if (path.length === 0) return tree.reset(value);
  return tree.unfold(...parent(path)).insert(path[path.length - 1], value);
}

function deleteAt(tree, path) {
  if (path.length > 0) return tree.unfold(...parent(path)).remove(path[path.length - 1]);
  if (tree.value === undefined) throw patchError('deleted node encountered during delete operation');
  return tree.reset(undefined);
}

const renderAt = (tree, path) => tree.unfold(...all(path)).render();

// What OPA's fmt prints for a rendered value: a deleted root renders as Go's nil.
const shown = (v) => (v === undefined ? '<nil>' : textOf(v));

const OPERATIONS = new Map([
  ['add', (tree, path, op) => insertAt(tree, path, required(op, 'value'))],
  ['remove', (tree, path) => deleteAt(tree, path)],
  [
    'replace',
    (tree, path, op) => {
      deleteAt(tree, path);
      insertAt(tree, path, required(op, 'value'));
    },
  ],
  [
    'move',
    (tree, path, op) => {
      const from = segments(required(op, 'from'));
      const chunk = renderAt(tree, from);
      deleteAt(tree, from);
      insertAt(tree, path, chunk);
    },
  ],
  [
    'copy',
    (tree, path, op) => {
      const from = segments(required(op, 'from'));
      insertAt(tree, path, renderAt(tree, from));
    },
  ],
  [
    'test',
    (tree, path, op) => {
      const chunk = renderAt(tree, path);
      const value = required(op, 'value');
      if (chunk === undefined || !equal(chunk, value)) {
        throw patchError(`value from EditTree != patch value.\n\nExpected: ${textOf(value)}\n\nFound: ${shown(chunk)}`);
      }
    },
  ],
]);

function apply(tree, operation) {
  if (!isObject(operation)) {
    throw patchError('must be an array of JSON-Patch objects, but at least one element is not an object');
  }
  const pathTerm = required(operation, 'path');
  const op = required(operation, 'op');
  if (typeof op !== 'string') throw patchError(`attribute 'op' must be a string but found: ${typeName(op)}`);
  const path = segments(pathTerm);
  const run = OPERATIONS.get(op);
  if (run === undefined) throw patchError(`unrecognized op: '${op}'`);
  run(tree, path, operation);
}

defineBuiltin(PATCH, {
  fn([doc, operations]) {
    operandOf(PATCH, 2, operations, 'array');
    const tree = new EditNode(doc);
    for (const operation of operations) apply(tree, operation);
    return tree.render();
  },
});

defineBuiltin('json.pointer_escape', {
  fn([s]) {
    operandOf('json.pointer_escape', 1, s, 'string');
    return s.replaceAll('~', '~0').replaceAll('/', '~1');
  },
});
