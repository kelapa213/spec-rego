// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (Go's unicode.IsSpace).
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, input: '{}', ...options });
const value = (query, options) => JSON.parse(run(query, options))[0].bindings.x;

function builtinError(query, message, input = '{}') {
  assert.throws(() => run(query, { strict: true, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
    return true;
  });
}

test('trim cuts a cutset of runes from both ends', () => {
  assert.equal(value('x := trim("  hello  ", " ")'), 'hello');
  assert.equal(value('x := trim("xyxhelloxyx", "xy")'), 'hello');
  assert.equal(value('x := trim("hello", "")'), 'hello');
  assert.equal(value('x := trim("aaa", "a")'), '');
  assert.equal(value('x := trim("åßhelloßå", "åß")'), 'hello');
  assert.equal(value('x := trim("😀hello😀", "😀")'), 'hello');
  assert.equal(value('x := trim("e\\u0301hello", "e")'), '\u0301hello');
});

test('trim_left and trim_right cut one end', () => {
  assert.equal(value('x := trim_left("  hello  ", " ")'), 'hello  ');
  assert.equal(value('x := trim_right("  hello  ", " ")'), '  hello');
});

test('trim_prefix and trim_suffix remove one exact affix', () => {
  assert.equal(value('x := trim_prefix("hello world", "hello ")'), 'world');
  assert.equal(value('x := trim_prefix("hello", "x")'), 'hello');
  assert.equal(value('x := trim_prefix("hello", "")'), 'hello');
  assert.equal(value('x := trim_prefix("aaa", "aa")'), 'a');
  assert.equal(value('x := trim_suffix("hello world", " world")'), 'hello');
  assert.equal(value('x := trim_suffix("hello", "x")'), 'hello');
  assert.equal(value('x := trim_suffix("aaa", "aa")'), 'a');
});

test("trim_space cuts Go's unicode.IsSpace, no more", () => {
  assert.equal(value('x := trim_space(" \\t\\n hello \\r\\n ")'), 'hello');
  assert.equal(value('x := trim_space("\\u00a0hello\\u00a0")'), 'hello');
  assert.equal(value('x := trim_space("\\u0085hello\\u0085")'), 'hello');
  assert.equal(value('x := trim_space("\\u2028hello\\u2029")'), 'hello');
  assert.equal(value('x := trim_space("\\u3000hello\\u3000")'), 'hello');
  assert.equal(value('x := trim_space("\\ufeffhello\\ufeff")'), '\ufeffhello\ufeff');
  assert.equal(value('x := trim_space("\\u200bhello\\u200b")'), '\u200bhello\u200b');
});

test('a non-string operand is a builtin error, undefined without strict', () => {
  assert.equal(run('x := trim(input.missing, " ")'), '[]');
  assert.equal(run('x := trim(input.n, " ")', { input: '{"n":1}' }), '[]');
  assert.throws(() => run('x := trim(1, " ")'), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_type_error', 'trim: invalid argument(s)']);
    return true;
  });
  builtinError('x := trim(input.n, " ")', 'trim: operand 1 must be string but got number', '{"n":1}');
  builtinError('x := trim("a", input.n)', 'trim: operand 2 must be string but got number', '{"n":1}');
  builtinError('x := trim_space(input.b)', 'trim_space: operand 1 must be string but got boolean', '{"b":true}');
  builtinError('x := trim_prefix(input.a, "a")', 'trim_prefix: operand 1 must be string but got array', '{"a":[1]}');
});
