// L086-hashes: crypto.md5/sha1/sha256. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('crypto.md5/sha1/sha256', () => {
  assert.deepEqual(x("x = crypto.md5(\"abc\")"), ["900150983cd24fb0d6963f7d28e17f72"]);
  assert.deepEqual(x("x = crypto.sha256(\"\")"), ["e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"]);
});
