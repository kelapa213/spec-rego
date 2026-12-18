// L085-cidr-merge: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L085-cidr-merge basics', () => {
  assert.equal(run("x = net.cidr_merge([\"10.0.0.0/9\",\"10.128.0.0/9\"])").includes("10.0.0.0/8"), true);
});
