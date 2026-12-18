// L063-json-remove: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });
const x = (query, opts) => JSON.parse(run(query, opts)).map((row) => row.bindings?.x);

function error(query, code, message, opts = {}) {
  assert.throws(() => run(query, opts), (err) => {
    assert.deepEqual([err.code, err.message], [code, message]);
    return true;
  });
}

test('remove deletes named subtrees', () => {
  assert.deepEqual(x('x = json.remove({"a": {"x": 1, "y": 2}, "b": 3}, {"a/x"})'), [{ a: { y: 2 }, b: 3 }]);
  assert.deepEqual(x('x = json.remove({"a": [10, 20, 30]}, {"a/1"})'), [{ a: [10, 30] }]);
  assert.deepEqual(x('x = json.remove({"a": 1}, set())'), [{ a: 1 }]);
  error('x = json.remove({1, 2}, {"a"})', 'rego_type_error', 'json.remove: invalid argument(s)');
});
