// L065-json-marshal: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });
const x = (query, opts) => JSON.parse(run(query, opts)).map((row) => row.bindings?.x);

test('Go encoding/json text', () => {
  assert.deepEqual(x('x = json.marshal({"b": 1, "a": [1.0, "<>&"]})'), ['{"a":[1.0,"\\u003c\\u003e\\u0026"],"b":1}']);
  assert.deepEqual(x('x = json.marshal({1: "x", "1": "y"})'), ['{"1":"y"}']);
  assert.deepEqual(x('x = json.marshal({3, 1, 2})'), ['[1,2,3]']);
  assert.deepEqual(x('x = json.marshal(1E+3)'), ['1E+3']);
});
