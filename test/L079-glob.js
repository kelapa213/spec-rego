// L079-glob: glob.match, glob.quote_meta. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('glob.match, glob.quote_meta', () => {
  assert.deepEqual(x("x = glob.match(\"*.txt\", [], \"a.txt\")"), [true]);
  assert.deepEqual(x("x = glob.match(\"a/*/c\", [\"/\"], \"a/b/c\")"), [true]);
  assert.deepEqual(x("x = glob.quote_meta(\"a*b\")"), ["a\\*b"]);
});
