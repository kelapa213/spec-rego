// L095-annotations: METADATA annotation blocks. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('valid METADATA block compiles', () => {
  assert.deepEqual(x('x = data.test.p', { modules: ['package test\n\n# METADATA\n# title: T\np := 1\n'] }), [1]);
  assert.deepEqual(x('x = data.test.p', { modules: ['# METADATA\n# scope: package\npackage test\n\np := 1\n'] }), [1]);
});

test('invalid scope is a parse error, ahead of unsafe-var', () => {
  assert.throws(() => rego({ query: 'x = data.test.p', modules: ['package test\n\n# METADATA\n# scope: bogus\np := y\n'] }),
    (err) => err.code === 'rego_parse_error');
});
