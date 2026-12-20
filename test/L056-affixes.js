// L056-affixes: prebuilt tests. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);
// Wrong-typed literals are compile errors in OPA; runtime refusal is tested through input.
const boundIn = (query, input) => JSON.parse(rego({ query, input })).map((row) => row.bindings?.x);

test('startswith and endswith', () => {
  assert.deepEqual(bound('x := startswith("hello", "he")'), [true]);
  assert.deepEqual(bound('x := startswith("hello", "lo")'), [false]);
  assert.deepEqual(bound('x := startswith("hello", "")'), [true]);
  assert.deepEqual(bound('x := endswith("hello", "lo")'), [true]);
  assert.deepEqual(bound('x := endswith("hello", "he")'), [false]);
  assert.deepEqual(boundIn('x := startswith(input, "a")', '1'), []);
});

test('any prefix and suffix match over strings, arrays and sets', () => {
  assert.deepEqual(bound('x := strings.any_prefix_match("hello", ["x", "he"])'), [true]);
  assert.deepEqual(bound('x := strings.any_prefix_match(["foo", "bar"], "ba")'), [true]);
  assert.deepEqual(bound('x := strings.any_prefix_match({"foo"}, {"x", "y"})'), [false]);
  assert.deepEqual(bound('x := strings.any_suffix_match("hello", {"lo", "x"})'), [true]);
  assert.deepEqual(bound('x := strings.any_suffix_match([], "x")'), [false]);
  assert.deepEqual(bound('x := strings.any_prefix_match("hello", [])'), [false]);
  assert.deepEqual(boundIn('x := strings.any_prefix_match(input, "a")', '["a", 1]'), []);
  assert.deepEqual(boundIn('x := strings.any_prefix_match(input, "a")', '1'), []);
});
