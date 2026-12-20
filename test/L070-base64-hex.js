// L070-base64-hex: base64/base64url/hex encode+decode. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('base64/base64url/hex encode+decode', () => {
  assert.deepEqual(x("x = base64.encode(\"foo\")"), ["Zm9v"]);
  assert.deepEqual(x("x = hex.encode(\"foo\")"), ["666f6f"]);
  assert.deepEqual(x("x = base64.is_valid(\"Zm9v\")"), [true]);
  assert.deepEqual(x("x = base64url.decode(\"Zm9v\")"), ["foo"]);
});
