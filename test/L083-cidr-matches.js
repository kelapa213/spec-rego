// L083-cidr-matches: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L083-cidr-matches basics', () => {
  assert.equal(run("x = net.cidr_contains_matches([\"10.0.0.0/8\"],\"10.1.2.3\")").includes("10.1.2.3"), true);
});
