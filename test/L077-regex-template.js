// L077-regex-template: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L077-regex-template basics', () => {
  assert.equal(run('x = regex.template_match("hi {.*}", "hi bob", "{", "}")').includes("true"), true);
});
