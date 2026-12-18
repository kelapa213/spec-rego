// L087-hmac: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L087-hmac basics', () => {
  assert.equal(run("x = crypto.hmac.equal(\"a\",\"a\")").includes("true"), true);
});
