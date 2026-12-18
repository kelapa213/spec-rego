// L074-regex-find: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L074-regex-find basics', () => {
  assert.equal(run("x = regex.find_n(\"[0-9]+\",\"a1b22\",-1)").includes("\"22\""), true);
});
