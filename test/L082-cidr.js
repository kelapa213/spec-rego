// L082-cidr: net.cidr_is_valid/contains/intersects. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const x = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('net.cidr_is_valid/contains/intersects', () => {
  assert.deepEqual(x("x = net.cidr_contains(\"10.0.0.0/8\", \"10.1.2.3\")"), [true]);
  assert.deepEqual(x("x = net.cidr_is_valid(\"10.0.0.0/33\")"), [false]);
  assert.deepEqual(x("x = net.cidr_intersects(\"10.0.0.0/8\", \"11.0.0.0/8\")"), [false]);
});
