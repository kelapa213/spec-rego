// L075-regex-split: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L075-regex-split basics', () => {
  assert.equal(run("x = regex.split(\",\",\"a,b,c\")").includes("\"a\""), true);
});
