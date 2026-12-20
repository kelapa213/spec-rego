// L065-json-marshal: json.marshal (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const marshal = (term) => JSON.parse(rego({ query: `json.marshal(${term})` }))[0].expressions[0].value;

test('numbers keep their text; sets are arrays; keys sorted', () => {
  assert.equal(marshal('{"b": 1, "a": [1.50, {"z", "y"}], "c": null}'), '{"a":[1.50,["y","z"]],"b":1,"c":null}');
  assert.equal(marshal('1e3'), '1e3');
  assert.equal(marshal('-0'), '-0');
  assert.equal(marshal('123456789012345678901234567890'), '123456789012345678901234567890');
  assert.equal(marshal('[{"k": "v"}, null, false, -1.5e-3]'), '[{"k":"v"},null,false,-1.5e-3]');
});

test('non-string keys become their JSON text', () => {
  assert.equal(marshal('{[1]: 2, 3: 4}'), '{"3":4,"[1]":2}');
  assert.equal(marshal('{1.50: 1, "1.5": 2}'), '{"1.5":2,"1.50":1}');
  assert.equal(marshal('{{1, 2}: "a"}'), '{"[1,2]":"a"}');
  assert.equal(marshal('{null: 1, true: 2}'), '{"null":1,"true":2}');
});

test('strings escape as Go\'s HTML-safe encoder does', () => {
  assert.equal(marshal('"x<y&\\"z\\u2028"'), '"x\\u003cy\\u0026\\"z\\u2028"');
  assert.equal(marshal('"\\b\\f\\n\\r\\u007f>\\u2029"'), '"\\b\\f\\n\\r\u007f\\u003e\\u2029"');
  assert.equal(marshal('"é\\u0001\\t"'), '"é\\u0001\\t"');
});
