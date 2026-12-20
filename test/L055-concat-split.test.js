// L055-concat-split: concat, split, strings.split_n (DESIGN.md "Leaves").
// Expected outcomes match OPA v1.23.0 (v1/topdown/strings.go).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rego } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES_PATH = join(HERE, '..', 'examples', 'L055-concat-split.json');
const EXAMPLES = JSON.parse(readFileSync(EXAMPLES_PATH, 'utf8'));

const run = (query, opts = {}) => rego({ query, ...opts });
const evalExpr = (query, opts = {}) => JSON.parse(run(query, opts)).map((r) => r.expressions[0].value);
const evalBindings = (query, opts = {}) => JSON.parse(run(query, opts)).map((r) => r.bindings);

function assertRegoError(fn, code, expectedMessage) {
  assert.throws(fn, (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, code);
    assert.equal(err.message, expectedMessage);
    return true;
  });
}

function runExampleCase(c) {
  const opts = { modules: c.modules ?? [], query: c.query, strict: c.strict === true };
  if (c.data !== undefined) opts.data = c.data;
  if (c.input !== undefined) opts.input = c.input;
  if (c.expect.error !== undefined) {
    assert.throws(() => rego(opts), (err) => {
      assert.equal(err.name, 'RegoError');
      assert.equal(err.code, c.expect.error.code);
      assert.ok(err.message.includes(c.expect.error.contains), `${err.message} should contain ${c.expect.error.contains}`);
      return true;
    });
    return;
  }
  const rows = JSON.parse(rego(opts));
  assert.deepEqual(rows.map((r) => r.bindings), c.expect.result);
}

test('all examples/L055-concat-split.json cases pass (32 OPA conformance cases)', () => {
  assert.equal(EXAMPLES.length, 32);
  for (const c of EXAMPLES) runExampleCase(c);
});

test('concat: arrays, sets in ast.Compare order, empty collections, Unicode, output unification', () => {
  assert.deepEqual(evalExpr('concat("-", ["a", "b", "c"])'), ['a-b-c']);
  assert.deepEqual(evalExpr('concat("", ["a", "😀", "b"])'), ['a😀b']);
  assert.deepEqual(evalExpr('concat(",", [])'), ['']);
  assert.deepEqual(evalExpr('concat(",", set())'), ['']);
  assert.deepEqual(evalExpr('concat(",", ["solo"])'), ['solo']);
  assert.deepEqual(evalExpr('concat(",", {"solo"})'), ['solo']);
  assert.deepEqual(evalExpr('concat("|", {"\\uffff", "😀", "a", "b", "é"})'), ['a|b|é|\uffff|😀']);
  assert.deepEqual(evalExpr('concat("::", ["", "", ""])'), ['::::']);
  assert.deepEqual(evalBindings('concat("/", ["a", "b"], out)'), [{ out: 'a/b' }]);
  assert.deepEqual(evalBindings('concat("/", ["a", "b"], "a-b")'), []);
});

test('concat: strict and non-strict operand and element type errors', () => {
  assertRegoError(
    () => run('concat(input.d, ["a"])', { input: '{"d": 1}', strict: true }),
    'eval_type_error',
    'concat: operand 1 must be string but got number',
  );
  assertRegoError(
    () => run('concat(",", input.x)', { input: '{"x": 1}', strict: true }),
    'eval_type_error',
    'concat: operand 2 must be one of {set, array} but got number',
  );
  assertRegoError(
    () => run('concat(",", input.x)', { input: '{"x": "abc"}', strict: true }),
    'eval_type_error',
    'concat: operand 2 must be one of {set, array} but got string',
  );
  assertRegoError(
    () => run('concat(",", input.x)', { input: '{"x": {}}', strict: true }),
    'eval_type_error',
    'concat: operand 2 must be one of {set, array} but got object',
  );
  assertRegoError(
    () => run('concat(input.d, input.x)', { input: '{"d": 1, "x": 2}', strict: true }),
    'eval_type_error',
    'concat: operand 1 must be string but got number',
  );
  assertRegoError(
    () => run('concat(",", input.x)', { input: '{"x": ["a", 1, true]}', strict: true }),
    'eval_type_error',
    'concat: operand 2 must be array of strings but got array containing number',
  );
  assertRegoError(
    () => run('concat(",", {input.a, input.b, input.c})', { input: '{"a": "x", "b": true, "c": null}', strict: true }),
    'eval_type_error',
    'concat: operand 2 must be set of strings but got set containing null',
  );
  assertRegoError(
    () => run('concat(",", [x | x := [1, "a"][_]])', { strict: true }),
    'eval_type_error',
    'concat: operand 2 must be array of strings but got array containing number',
  );
  assert.deepEqual(evalExpr('concat(",", input.x)', { input: '{"x": ["a", 1]}', strict: false }), []);
  assert.deepEqual(evalExpr('concat(input.d, ["a"])', { input: '{"d": 1}', strict: false }), []);
});

test('split: delimiters, empty string/delimiter, Unicode runes, overlap, errors', () => {
  assert.deepEqual(evalExpr('split("a.b.c", ".")'), [['a', 'b', 'c']]);
  assert.deepEqual(evalExpr('split("abc", ".")'), [['abc']]);
  assert.deepEqual(evalExpr('split("", ".")'), [['']]);
  assert.deepEqual(evalExpr('split("", "")'), [[]]);
  assert.deepEqual(evalExpr('split("a😀b🎉e\\u0301", "")'), [['a', '😀', 'b', '🎉', 'e', '\u0301']]);
  assert.deepEqual(evalExpr('split(".a..b.", ".")'), [['', 'a', '', 'b', '']]);
  assert.deepEqual(evalExpr('split("aaaaa", "aa")'), [['', '', 'a']]);
  assert.deepEqual(evalExpr('split("a😀b😀c", "😀")'), [['a', 'b', 'c']]);
  assert.deepEqual(evalExpr('split("a[b]c", "[b]")'), [['a', 'c']]);
  assert.deepEqual(evalBindings('split("x:y:z", ":", [a, "y", b])'), [{ a: 'x', b: 'z' }]);

  assertRegoError(
    () => run('split(input.s, ".")', { input: '{"s": 1}', strict: true }),
    'eval_type_error',
    'split: operand 1 must be string but got number',
  );
  assertRegoError(
    () => run('split("a", input.d)', { input: '{"d": false}', strict: true }),
    'eval_type_error',
    'split: operand 2 must be string but got boolean',
  );
  assert.deepEqual(evalExpr('split(input.s, ".")', { input: '{"s": 1}', strict: false }), []);
});

test('strings.split_n: positive, negative, zero, empty, Unicode, and int64 boundaries', () => {
  assert.deepEqual(evalExpr('strings.split_n("a.b.c.d", ".", 2)'), [['a', 'b']]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c.d", ".", -2)'), [['c', 'd']]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c.d", ".", 0)'), [[]]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c.d", ".", -0)'), [[]]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c.d", ".", -0.0)'), [[]]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c.d", ".", 1.0)'), [['a']]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c.d", ".", -1.0)'), [['d']]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c", ".", 1.00000000000000000)'), [['a']]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c", ".", -1.00000000000000000)'), [['c']]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c", ".", 9223372036854775807)'), [['a', 'b', 'c']]);
  assert.deepEqual(evalExpr('strings.split_n("a.b.c", ".", -9223372036854775808)'), [['a', 'b', 'c']]);
  assert.deepEqual(evalExpr('strings.split_n("", ".", 0)'), [[]]);
  assert.deepEqual(evalExpr('strings.split_n("", ".", 1)'), [['']]);
  assert.deepEqual(evalExpr('strings.split_n("", ".", -1)'), [['']]);
  assert.deepEqual(evalExpr('strings.split_n("", "", 2)'), [[]]);
  assert.deepEqual(evalExpr('strings.split_n("", "", -2)'), [[]]);
  assert.deepEqual(evalExpr('strings.split_n("a😀b🎉c", "", 2)'), [['a', '😀']]);
  assert.deepEqual(evalExpr('strings.split_n("a😀b🎉c", "", -2)'), [['🎉', 'c']]);
  assert.deepEqual(evalExpr('strings.split_n(".a.b.", ".", 2)'), [['', 'a']]);
  assert.deepEqual(evalExpr('strings.split_n(".a.b.", ".", -2)'), [['b', '']]);
  assert.deepEqual(evalBindings('strings.split_n("a.b.c", ".", -2, out)'), [{ out: ['b', 'c'] }]);

  for (const bad of ['1.5', '1e0', '1e2', '1.000000000000000000', '-1.000000000000000000', '9223372036854775808', '-9223372036854775809']) {
    assertRegoError(
      () => run(`strings.split_n("a.b.c", ".", ${bad})`, { strict: true }),
      'eval_type_error',
      'strings.split_n: operand 3 must be integer number but got floating-point number',
    );
  }
  assertRegoError(
    () => run('strings.split_n(input.a, ".", 1)', { input: '{"a": null}', strict: true }),
    'eval_type_error',
    'strings.split_n: operand 1 must be string but got null',
  );
  assertRegoError(
    () => run('strings.split_n("a", input.b, 1)', { input: '{"b": []}', strict: true }),
    'eval_type_error',
    'strings.split_n: operand 2 must be string but got array',
  );
  assertRegoError(
    () => run('strings.split_n("a", ".", input.c)', { input: '{"c": "1"}', strict: true }),
    'eval_type_error',
    'strings.split_n: operand 3 must be number but got string',
  );
  assert.deepEqual(evalExpr('strings.split_n("a.b.c", ".", 1.5)', { strict: false }), []);
});

test('undefined operands, default fallback, and backtracking', () => {
  assert.deepEqual(evalExpr('concat(",", input.missing)', { input: '{}', strict: true }), []);
  assert.deepEqual(evalExpr('split(input.missing, ".")', { input: '{}', strict: true }), []);
  assert.deepEqual(evalExpr('strings.split_n(input.missing, ".", 1)', { input: '{}', strict: true }), []);

  const fb = ['package f\ndefault p := "ok"\np := strings.split_n("a.b", ".", 1.5)\n'];
  assert.deepEqual(evalExpr('data.f.p', { modules: fb, strict: false }), ['ok']);
  assertRegoError(
    () => run('data.f.p', { modules: fb, strict: true }),
    'eval_type_error',
    'strings.split_n: operand 3 must be integer number but got floating-point number',
  );

  assert.deepEqual(
    evalBindings('xs := ["a.b", "c.d"]; out := split(xs[i], ".")'),
    [{ i: 0, out: ['a', 'b'], xs: ['a.b', 'c.d'] }, { i: 1, out: ['c', 'd'], xs: ['a.b', 'c.d'] }],
  );
});
