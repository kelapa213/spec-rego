// L092-time-parts: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L092-time-parts basics', () => {
  assert.equal(run("x = time.date(0)").includes("[1970,1,1]"), true);
  assert.equal(run("x = time.weekday(0)").includes("Thursday"), true);
});
