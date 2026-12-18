// L084-cidr-expand: smoke tests; expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });

test('L084-cidr-expand basics', () => {
  assert.equal(run("x = net.cidr_expand(\"192.168.1.0/30\")").includes("192.168.1.3"), true);
});
