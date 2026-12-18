// L061-sprintf: expected outcomes are OPA v1.23.0's.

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

test('verbs, flags, width, precision', () => {
  assert.deepEqual(x('x = sprintf("%05.2f", [3.14159])'), ['03.14']);
  assert.deepEqual(x('x = sprintf("%#x", [255])'), ['0xff']);
  assert.deepEqual(x('x = sprintf("%-6s|", ["ab"])'), ['ab    |']);
  assert.deepEqual(x('x = sprintf("%q", ["a\\nb"])'), ['"a\\nb"']);
  assert.deepEqual(x('x = sprintf("%v %#v %T", [[1, 2], {"a": 1}, "s"])'), ['[1, 2] "{\\"a\\": 1}" string']);
});
test('bad verbs and missing/extra are spelled, not thrown', () => {
  assert.deepEqual(x('x = sprintf("%d", [])'), ['%!d(MISSING)']);
  assert.deepEqual(x('x = sprintf("%t", [true])'), ['%!t(string=true)']);
  assert.deepEqual(x('x = sprintf("hi", [1, "a"])'), ['hi%!(EXTRA int64=1, string=a)']);
});
test('static refusal and runtime operand errors', () => {
  error('x = sprintf([], [1])', 'rego_type_error', 'sprintf: invalid argument(s)');
  error('x = sprintf("%d", input.a)', 'eval_type_error', 'sprintf: operand 2 must be array but got object', { strict: true, input: '{"a":{}}' });
});
