// L058-case-reverse: lower, upper, strings.reverse (DESIGN.md "Leaves").
// Expected outcomes match OPA v1.23.0 (v1/topdown/strings.go and Go 1.27.4 unicode case tables).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rego } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES_PATH = join(HERE, '..', 'examples', 'L058-case-reverse.json');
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

test('all examples/L058-case-reverse.json cases pass (8 OPA conformance cases)', () => {
  assert.equal(EXAMPLES.length, 8);
  for (const c of EXAMPLES) runExampleCase(c);
});

test('lower: ASCII, Go per-rune Unicode semantics (no final sigma or 1-to-many), supplementary scripts', () => {
  assert.deepEqual(evalExpr('lower("")'), ['']);
  assert.deepEqual(evalExpr('lower("Hello World 123!")'), ['hello world 123!']);
  assert.deepEqual(evalExpr('lower("already lower 😀")'), ['already lower 😀']);
  // Go strings.ToLower maps U+0130 (İ) to 'i' (1 rune, not "i\u0307"),
  // maps U+212A (K) to 'k', U+1E9E (ẞ) to 'ß', and never uses final sigma ς.
  assert.deepEqual(evalExpr('lower("İ")'), ['i']);
  assert.deepEqual(evalExpr('lower("ı")'), ['ı']);
  assert.deepEqual(evalExpr('lower("ßẞKſﬁ")'), ['ßßkſﬁ']);
  assert.deepEqual(evalExpr('lower("Σ ΟΣ ΟΔΥΣΣΕΥΣ")'), ['σ οσ οδυσσευσ']);
  assert.deepEqual(evalExpr('lower("ǅǈǋǲ")'), ['ǆǉǌǳ']);
  assert.deepEqual(evalExpr('lower("𐐀𐐁𐐧𐒰𑢠𖹀")'), ['𐐨𐐩𐑏𐓘𑣀𖹠']);
  assert.deepEqual(evalExpr('lower("A\\u0301")'), ['a\u0301']);
  assert.deepEqual(evalBindings('lower("ABC", out)'), [{ out: 'abc' }]);
  assert.deepEqual(evalBindings('lower("ABC", "ABC")'), []);
});

test('upper: ASCII, Go per-rune Unicode semantics (no ß->SS or ligature expansion), supplementary scripts', () => {
  assert.deepEqual(evalExpr('upper("")'), ['']);
  assert.deepEqual(evalExpr('upper("Hello World 123!")'), ['HELLO WORLD 123!']);
  assert.deepEqual(evalExpr('upper("ALREADY UPPER 😀")'), ['ALREADY UPPER 😀']);
  // Go strings.ToUpper leaves ß, ligatures, and multi-rune expansions unchanged,
  // while mapping 1-to-1 runes such as ı->I, ſ->S, ς->Σ, and supplementary scripts.
  assert.deepEqual(evalExpr('upper("ßẞİıKſﬁςσ")'), ['ßẞİIKSﬁΣΣ']);
  assert.deepEqual(evalExpr('upper("ŉǰΐΰևẖẗẘẙẚﬀﬂﬃﬄﬅﬆ")'), ['ŉǰΐΰևẖẗẘẙẚﬀﬂﬃﬄﬅﬆ']);
  assert.deepEqual(evalExpr('upper("ǅǈǋǲ")'), ['ǄǇǊǱ']);
  assert.deepEqual(evalExpr('upper("𐐨𐐩𐑏𐓘𑣀𖹠")'), ['𐐀𐐁𐐧𐒰𑢠𖹀']);
  assert.deepEqual(evalBindings('upper("abc", out)'), [{ out: 'ABC' }]);
  assert.deepEqual(evalBindings('upper("abc", "abc")'), []);
});

test('strings.reverse: ASCII, empty, surrogate pairs, combining marks, emoji modifiers', () => {
  assert.deepEqual(evalExpr('strings.reverse("")'), ['']);
  assert.deepEqual(evalExpr('strings.reverse("a")'), ['a']);
  assert.deepEqual(evalExpr('strings.reverse("abcdef")'), ['fedcba']);
  assert.deepEqual(evalExpr('strings.reverse("😀")'), ['😀']);
  assert.deepEqual(evalExpr('strings.reverse("e\\u0301a😀b🎉")'), ['🎉b😀a\u0301e']);
  assert.deepEqual(evalExpr('strings.reverse("👍🏽")'), ['🏽👍']);
  assert.deepEqual(evalBindings('strings.reverse("ab😀", out)'), [{ out: '😀ba' }]);
  assert.deepEqual(evalBindings('strings.reverse("ab", "ab")'), []);
});

test('strict and non-strict operand type errors, undefined operands, fallback, backtracking', () => {
  assertRegoError(
    () => run('lower(input.x)', { input: '{"x": 123}', strict: true }),
    'eval_type_error',
    'lower: operand 1 must be string but got number',
  );
  assertRegoError(
    () => run('upper(input.x)', { input: '{"x": true}', strict: true }),
    'eval_type_error',
    'upper: operand 1 must be string but got boolean',
  );
  assertRegoError(
    () => run('strings.reverse(input.x)', { input: '{"x": 123}', strict: true }),
    'eval_type_error',
    'strings.reverse: operand 1 must be string but got number',
  );
  assertRegoError(
    () => run('strings.reverse(input.x)', { input: '{"x": {"a": 1}}', strict: true }),
    'eval_type_error',
    'strings.reverse: operand 1 must be string but got object',
  );
  assert.deepEqual(evalExpr('lower(input.x)', { input: '{"x": 123}', strict: false }), []);
  assert.deepEqual(evalExpr('upper(input.x)', { input: '{"x": null}', strict: false }), []);
  assert.deepEqual(evalExpr('strings.reverse(input.x)', { input: '{"x": []}', strict: false }), []);

  assert.deepEqual(evalExpr('lower(input.missing)', { input: '{}', strict: true }), []);
  assert.deepEqual(evalExpr('upper(input.missing)', { input: '{}', strict: true }), []);
  assert.deepEqual(evalExpr('strings.reverse(input.missing)', { input: '{}', strict: true }), []);

  const fb = ['package f\ndefault p := "fb"\np := lower(input.x)\n'];
  assert.deepEqual(evalExpr('data.f.p', { modules: fb, input: '{"x": 1}', strict: false }), ['fb']);
  assertRegoError(
    () => run('data.f.p', { modules: fb, input: '{"x": 1}', strict: true }),
    'eval_type_error',
    'lower: operand 1 must be string but got number',
  );

  assert.deepEqual(
    evalBindings('xs := ["Ab", "😀c"]; out := strings.reverse(upper(xs[i]))'),
    [{ i: 0, out: 'BA', xs: ['Ab', '😀c'] }, { i: 1, out: 'C😀', xs: ['Ab', '😀c'] }],
  );
});
