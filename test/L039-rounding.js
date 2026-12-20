// L039-rounding: abs, ceil, floor, round. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value (numbers exactly as written), or undefined when the query is undefined.
const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
// The error `x := <expr>` raises under strict builtin errors, by code and whole message.
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('ints of the int32 window', () => {
  is('abs(-3)', '3');
  is('abs(-3.00)', '3');
  is('round(7)', '7');
  is('ceil(-7)', '-7');
  is('floor(2.0)', '2');
});

test('fractions', () => {
  is('round(2.5)', '3');
  is('round(-2.5)', '-3');
  is('round(2.4999)', '2');
  is('round(-0.4)', '0');
  is('ceil(1.2)', '2');
  is('ceil(-0.3)', '0');
  is('floor(-0.3)', '-1');
  is('floor(0.3)', '0');
  is('abs(-1.5)', '1.5');
  is('abs(-0.25)', '0.25');
});

test('numbers outside the window go through 64-bit floats', () => {
  is('abs(-10000000000)', '10000000000');
  is('round(1e3)', '1000');
  is('floor(5000000000.5)', '5000000000');
});

test('a non-number is a type error', () => {
  for (const name of ['abs', 'ceil', 'floor', 'round']) {
    fails(`${name}(input)`, 'eval_type_error', `${name}: operand 1 must be number but got string`, '"1"');
  }
});
