// L088-jwt-decode: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L088-jwt-decode basics', () => {
  assert.equal(run("x = io.jwt.decode(\"e30.e30.sig\")").includes("sig"), true);
});
