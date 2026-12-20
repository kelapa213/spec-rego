// L078-regex-globs: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L078-regex-globs basics', () => {
  assert.equal(run("x = regex.globs_match(\"a.*c\",\"[a-z]+\")").includes("true"), true);
  assert.equal(run("x = regex.globs_match(\"[a-z]+\",\"[0-9]+\")").includes("\"x\":false"), true);
});
