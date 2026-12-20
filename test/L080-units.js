// L080-units: units.parse, units.parse_bytes. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('units.parse, units.parse_bytes', () => {
  assert.deepEqual(x("x = units.parse(\"1Gi\")"), [1073741824]);
  assert.deepEqual(x("x = units.parse_bytes(\"1KB\")"), [1000]);
  assert.deepEqual(x("x = units.parse(\"1.5\")"), [1.5]);
});
