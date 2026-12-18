// L089-jwt-hs: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L089-jwt-hs basics', () => {
  assert.equal(run("x = io.jwt.verify_hs256(\"e30.e30.sig\",\"k\")").includes("false"), true);
});
