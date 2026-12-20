import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rego } from '../src/index.js';

const run = (query, input) =>
  JSON.parse(rego({ query, strict: true, ...(input === undefined ? {} : { input: JSON.stringify(input) }) }))[0]
    .bindings.x;

test('object.get by key and by path, with the default on a miss', () => {
  assert.equal(run('x := object.get({"a": 1}, "a", 2)'), 1);
  assert.equal(run('x := object.get({"a": 1}, "b", 2)'), 2);
  assert.deepEqual(run('x := object.get({"a": 1}, [], 2)'), { a: 1 });
  assert.equal(run('x := object.get({"a": {"b": [10, 20]}}, ["a", "b", 1], 2)'), 20);
  assert.equal(run('x := object.get({"a": {"b": [10, 20]}}, ["a", "b", 2], 2)'), 2);
  assert.equal(run('x := object.get({"a": {1, 2}}, ["a", 2], 9)'), 2);
  assert.equal(run('x := object.get({"a": "s"}, ["a", 0], 9)'), 9);
  assert.equal(run('x := object.get({[1, 2]: 5}, [1, 2], 9)'), 9);
});

test('object.keys is the set of keys, and non-objects error in OPA words', () => {
  assert.deepEqual(run('x := object.keys({"b": 1, "a": 2, 1: 3})'), [1, 'a', 'b']);
  assert.deepEqual(run('x := object.keys({})'), []);
  assert.throws(
    () => run('x := object.get(input.a, "k", 0)', { a: [1] }),
    /object\.get: operand 1 must be object but got array/,
  );
  assert.throws(() => run('x := object.keys(input.a)', { a: 's' }), /object\.keys: operand 1 must be object but got string/);
});
