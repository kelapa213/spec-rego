// L093-time-arith: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L093-time-arith basics', () => {
  assert.equal(run("x = time.add_date(0,1,0,0)").includes("31536000000000000"), true);
});
