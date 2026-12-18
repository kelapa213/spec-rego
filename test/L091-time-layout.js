// L091-time-layout: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L091-time-layout basics', () => {
  assert.equal(run("x = time.format([0,\"UTC\",\"2006-01-02\"])").includes("1970-01-01"), true);
  assert.equal(run("x = time.parse_ns(\"2006-01-02\",\"2024-02-29\")").includes("1709164800000000000"), true);
});
