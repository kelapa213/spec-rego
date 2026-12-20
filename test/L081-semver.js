// L081-semver: semver.is_valid, semver.compare. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('semver.is_valid, semver.compare', () => {
  assert.deepEqual(x("x = semver.is_valid(\"v1.2.3\")"), [true]);
  assert.deepEqual(x("x = semver.compare(\"1.0.0-alpha\", \"1.0.0\")"), [-1]);
  assert.deepEqual(x("x = semver.is_valid(\"1.2\")"), [false]);
});
