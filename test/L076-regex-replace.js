// L076-regex-replace: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L076-regex-replace basics', () => {
  assert.equal(run("x = regex.replace(\"a1\",\"([a-z])([0-9])\",\"$2$1\")").includes("1a"), true);
});
