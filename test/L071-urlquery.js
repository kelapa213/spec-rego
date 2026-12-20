// L071-urlquery: urlquery.encode/decode/encode_object/decode_object. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('urlquery.encode/decode/encode_object/decode_object', () => {
  assert.deepEqual(x("x = urlquery.encode(\"a b\")"), ["a+b"]);
  assert.deepEqual(x("x = urlquery.decode(\"a+b\")"), ["a b"]);
  assert.deepEqual(x("x = urlquery.decode_object(\"a=1&a=2\")"), [{"a":["1","2"]}]);
});
