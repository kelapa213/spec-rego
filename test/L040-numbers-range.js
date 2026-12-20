// L040-numbers-range: numbers.range and numbers.range_step over exact integers.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query, extra = {}) => JSON.parse(run(query, extra))[0].bindings.x;

test('range is inclusive ascending and descending', () => {
  assert.deepEqual(value('x := numbers.range(0, 0)'), [0]);
  assert.deepEqual(value('x := numbers.range(-2, 3)'), [-2, -1, 0, 1, 2, 3]);
  assert.deepEqual(value('x := numbers.range(2, -3)'), [2, 1, 0, -1, -2, -3]);
  assert.deepEqual(value('x := numbers.range(5, 2)'), [5, 4, 3, 2]);
  assert.deepEqual(value('x := numbers.range(49649733057, 49649733060)'), [49649733057, 49649733058, 49649733059, 49649733060]);
});

test('integer forms with a decimal point or exponent are accepted and printed as integers', () => {
  assert.deepEqual(value('x := numbers.range(1.0, 3.0)'), [1, 2, 3]);
  assert.deepEqual(value('x := numbers.range(1e0, 3e0)'), [1, 2, 3]);
  assert.deepEqual(value('x := numbers.range(1e2, 1e2)'), [100]);
});

test('range_step ascends, descends, and stops at the last value past the bound', () => {
  assert.deepEqual(value('x := numbers.range_step(0, 10, 2)'), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(value('x := numbers.range_step(0, -10, 2)'), [0, -2, -4, -6, -8, -10]);
  assert.deepEqual(value('x := numbers.range_step(10, 3, 2)'), [10, 8, 6, 4]);
  assert.deepEqual(value('x := numbers.range_step(2, 2, 2)'), [2]);
  assert.deepEqual(value('x := numbers.range_step(2, 5, 2)'), [2, 4]);
  assert.deepEqual(value('x := numbers.range_step(1024, 4096, 1024)'), [1024, 2048, 3072, 4096]);
  assert.deepEqual(value('x := numbers.range_step(0, 10, 99999999999999999999)'), [0]);
});

test('the output argument is matched and the call can be used as a boolean', () => {
  assert.deepEqual(value('x := [n | numbers.range(0, 2, n)]'), [[0, 1, 2]]);
  assert.equal(JSON.parse(run('numbers.range(0, 1)')).length, 1);
});

test('wrong operand types and non-positive steps raise OPA errors', () => {
  const errors = [
    ['numbers.range(3.14, 4)', undefined, 'eval_type_error', 'numbers.range: operand 1 must be integer number but got floating-point number'],
    ['numbers.range(3, 3.14)', undefined, 'eval_type_error', 'numbers.range: operand 2 must be integer number but got floating-point number'],
    ['numbers.range(input.a, 2)', '{"a":"1"}', 'eval_type_error', 'numbers.range: operand 1 must be integer but got string'],
    ['numbers.range(1, input.a)', '{"a":[2]}', 'eval_type_error', 'numbers.range: operand 2 must be integer but got array'],
    ['numbers.range_step(0, 10, -2)', undefined, 'eval_builtin_error', 'numbers.range_step: numbers.range_step: step must be a positive integer'],
    ['numbers.range_step(0, 10, 0)', undefined, 'eval_builtin_error', 'numbers.range_step: numbers.range_step: step must be a positive integer'],
    ['numbers.range_step(0, 10, 2.5)', undefined, 'eval_type_error', 'numbers.range_step: operand 3 must be integer number but got floating-point number'],
    ['numbers.range_step(0, 10, input.a)', '{"a":"2"}', 'eval_type_error', 'numbers.range_step: operand 3 must be integer but got string'],
  ];
  for (const [query, input, code, message] of errors) {
    const extra = input === undefined ? {} : { input };
    assert.throws(
      () => run(query, { ...extra, strict: true }),
      (err) => err.name === 'RegoError' && err.code === code && err.message === message,
      query,
    );
    assert.equal(run(query, extra), '[]', query);
  }
});
