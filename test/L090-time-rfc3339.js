// L090-time-rfc3339: time.parse_rfc3339_ns. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('time.parse_rfc3339_ns', () => {
  assert.deepEqual(x("x = time.parse_rfc3339_ns(\"1970-01-01T00:00:01Z\")"), [1000000000]);
  assert.deepEqual(x("x = time.parse_rfc3339_ns(\"1970-01-01T01:00:00+01:00\")"), [0]);
});
