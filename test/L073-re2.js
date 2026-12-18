// L073-re2: regex.match, regex.is_valid (RE2). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('regex.match, regex.is_valid (RE2)', () => {
  assert.deepEqual(x("x = regex.match(\"^a+$\", \"aaa\")"), [true]);
  assert.deepEqual(x("x = regex.match(\"a|ab\", \"ab\")"), [true]);
  assert.deepEqual(x("x = regex.is_valid(\"[a-\")"), [false]);
  assert.deepEqual(x("x = regex.match(\"\\\\d+\", \"abc123\")"), [true]);
});
