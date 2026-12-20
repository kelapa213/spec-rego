// L094-duration: time.parse_duration_ns. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('time.parse_duration_ns', () => {
  assert.deepEqual(x("x = time.parse_duration_ns(\"1h30m\")"), [5400000000000]);
  assert.deepEqual(x("x = time.parse_duration_ns(\"1d\")"), [86400000000000]);
  assert.deepEqual(x("x = time.parse_duration_ns(\"0\")"), [0]);
});
