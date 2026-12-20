// L044-sum-product: sum and product (DESIGN.md "Leaves").
// Every expected outcome below is OPA v1.23.0's own (`opa eval --format json`).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"s": "x", "z": null, "o": {"a": 1}}';
const text = (expr) => /"x":(.*?)\},"expressions"/.exec(rego({ query: `x := ${expr}`, input }))[1];

function fails(expr, message) {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.deepEqual([err.code, err.message], ['eval_type_error', message]);
    return true;
  });
}

test('integer values sum and multiply exactly', () => {
  assert.equal(text('sum([])'), '0');
  assert.equal(text('product(set())'), '1');
  assert.equal(text('sum([1.0, 2])'), '3');
  assert.equal(text('sum({1, 1.0, 2})'), '3');
  assert.equal(text('product({2.0, 2, 3})'), '6');
  assert.equal(text('sum([9223372036854775807, 1])'), '9223372036854775808');
});

test('sum of other numbers is a 64-bit float, product a 53-bit one', () => {
  assert.equal(text('sum([0.1, 0.2])'), '0.3');
  assert.equal(text('product([0.1, 3])'), '0.30000000000000004');
  assert.equal(text('sum([123456789123456789123, 0.5])'), '123456789123456789120');
  assert.equal(text('product([123456789123456789, 1.5])'), '185185183685185180');
  assert.equal(text('sum([1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1])'), '13.2000000000000000016');
});

test('the operand must be an array or set of numbers', () => {
  fails('sum(input.o)', 'sum: operand 1 must be one of {set, array} but got object');
  fails('sum([1.5, input.s, input.z])', 'sum: operand 1 must be array of numbers but got array containing string');
  fails('product({1.5, input.s, input.z})', 'product: operand 1 must be set of numbers but got set containing null');
  assert.equal(rego({ query: 'x := sum([input.s])', input }), '[]');
});
