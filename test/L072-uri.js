// L072-uri: uri.parse, uri.is_valid. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('uri.parse, uri.is_valid', () => {
  assert.deepEqual(x("x = uri.is_valid(\"http://example.com/p\")"), [true]);
  assert.deepEqual(x("x = uri.is_valid(\"http://exa mple.com/\")"), [false]);
});
