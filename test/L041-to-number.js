// L041-to-number: to_number, format_int. Expected outcomes are OPA v1.23.0's: to_number keeps a
// numeric string's own text, refuses inf/nan spellings as an operand type error, and reports
// Go's ParseFloat errors for the rest; format_int matches its base by text, formats a plain
// integer exactly at any size, and truncates other spellings through a 64-bit big.Float.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) =>
  JSON.parse(rego({ query, ...extra })).map((row) => row.bindings ?? {});
const value = (query, extra) => bindings(`x := ${query}`, extra).map((row) => row.x);
// The result text itself, for number spellings JSON.parse would erase.
const raw = (query, extra = {}) => rego({ query: `x := ${query}`, ...extra });
const fails = (query, code, message, extra = {}) => {
  assert.deepEqual(bindings(`x := ${query}`, extra), [], `${query} loose`);
  assert.throws(
    () => rego({ query: `x := ${query}`, strict: true, ...extra }),
    (err) => {
      assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
      return true;
    },
    query,
  );
};

test('to_number over null, booleans and numbers', () => {
  assert.deepEqual(value('to_number(null)'), [0]);
  assert.deepEqual(value('to_number(false)'), [0]);
  assert.deepEqual(value('to_number(true)'), [1]);
  assert.deepEqual(value('to_number(100.1)'), [100.1]);
  assert.ok(raw('to_number(1.0)').includes('"x":1.0'));
  assert.ok(raw('to_number(-0)').includes('"x":-0'));
  assert.deepEqual(bindings('to_number("3", x)'), [{ x: 3 }]);
  assert.deepEqual(bindings('to_number("3", 3)'), [{}]);
  assert.deepEqual(bindings('to_number("3", 4)'), []);
});

test('to_number of a string keeps its exact text', () => {
  assert.ok(raw('to_number("-42.0")').includes('"x":-42.0'));
  assert.ok(raw('to_number("1E+03")').includes('"x":1E+03'));
  assert.ok(raw('to_number("123456789012345678901234567890")')
    .includes('"x":123456789012345678901234567890'));
  assert.ok(raw('to_number("0.30000000000000004")').includes('"x":0.30000000000000004'));
  assert.ok(raw('to_number("1e100")').includes('"x":1e100'));
  assert.ok(raw('to_number("1e-100")').includes('"x":1e-100'));
  assert.ok(raw('to_number("0e99999")').includes('"x":0e99999'));
  assert.deepEqual(value('to_number(input)', { input: '"42.5"' }), [42.5]);
});

test('to_number of Go float spellings that are not JSON text', () => {
  assert.deepEqual(value('to_number("+42")'), [42]);
  assert.deepEqual(value('to_number(".5")'), [0.5]);
  assert.deepEqual(value('to_number("5.")'), [5]);
  assert.deepEqual(value('to_number("042")'), [42]);
  assert.ok(raw('to_number("1_000.50")').includes('"x":1000.50'));
  assert.deepEqual(value('to_number("0x1.8p1")'), [3]);
  assert.deepEqual(value('to_number("0x1p-2")'), [0.25]);
  assert.deepEqual(value('to_number("-0X10P0")'), [-16]);
  assert.deepEqual(value('to_number("0x_1p4")'), [16]);
});

test('to_number refuses inf and nan spellings as a type error', () => {
  for (const s of ['nan', 'NaN', '-nan', 'inf', '-inf', 'Infinity', '-Infinity', 'iNf',
    '--inf', '+-NaN', '++infinity']) {
    fails(`to_number("${s}")`, 'eval_type_error',
      'to_number: operand 1 must be valid number string but got string');
  }
});

test('to_number of a bad string is Go ParseFloat error', () => {
  for (const s of ['broken', '', ' 42', '42 ', '1.2.3', '0x10', '0b101', '1e', '.', '+',
    '1__000', '_1000', '1000_', '1_.5', 'infinityy', 'nan0']) {
    fails(`to_number("${s}")`, 'eval_builtin_error',
      `to_number: strconv.ParseFloat: parsing "${s}": invalid syntax`);
  }
  fails('to_number("1e309")', 'eval_builtin_error',
    'to_number: strconv.ParseFloat: parsing "1e309": value out of range');
  fails('to_number("-1e309")', 'eval_builtin_error',
    'to_number: strconv.ParseFloat: parsing "-1e309": value out of range');
  fails('to_number("0x1p1024")', 'eval_builtin_error',
    'to_number: strconv.ParseFloat: parsing "0x1p1024": value out of range');
  // Underflow is no ParseFloat error, but NumberChecked bounds the exponent.
  fails('to_number("1e-40000")', 'eval_builtin_error',
    'to_number: invalid number: number too big');
});

test('to_number of a collection is a type error naming the type', () => {
  for (const [input, type] of [['[1]', 'array'], ['{"a":1}', 'object']]) {
    fails('to_number(input)', 'eval_type_error',
      `to_number: operand 1 must be one of {null, boolean, number, string} but got ${type}`,
      { input });
  }
  const modules = ['package test\n\np := to_number({1, 2})\n'];
  assert.throws(
    () => rego({ query: 'data.test.p = x', modules, strict: true }),
    /to_number: operand 1 must be one of \{null, boolean, number, string\} but got set/,
  );
});

test('format_int in each base, truncating toward zero', () => {
  assert.deepEqual(value('format_int(255, 16)'), ['ff']);
  assert.deepEqual(value('format_int(255, 8)'), ['377']);
  assert.deepEqual(value('format_int(255, 2)'), ['11111111']);
  assert.deepEqual(value('format_int(255, 10)'), ['255']);
  assert.deepEqual(value('format_int(-255, 16)'), ['-ff']);
  assert.deepEqual(value('format_int(15.5, 16)'), ['f']);
  assert.deepEqual(value('format_int(15.9, 16)'), ['f']);
  assert.deepEqual(value('format_int(-15.9, 16)'), ['-f']);
  assert.deepEqual(value('format_int(0.9, 10)'), ['0']);
  assert.deepEqual(value('format_int(-0.9, 10)'), ['0']);
  assert.deepEqual(value('format_int(-0, 10)'), ['0']);
  assert.deepEqual(value('format_int(1e3, 10)'), ['1000']);
  assert.deepEqual(value('format_int(1.0, 2)'), ['1']);
  assert.deepEqual(bindings('format_int(3.1, 10, x)'), [{ x: '3' }]);
  assert.deepEqual(bindings('format_int(3.1, 10, "3")'), [{}]);
  assert.deepEqual(bindings('format_int(3.1, 10, "4")'), []);
});

test('format_int of a plain integer is exact past 64 bits', () => {
  const big = '18446744073709551617';
  assert.deepEqual(value(`format_int(${big}, 16)`), ['10000000000000001']);
  assert.deepEqual(value(`format_int(${big}, 10)`), [big]);
  assert.deepEqual(value(`format_int(${big}, 8)`), ['2000000000000000000001']);
  assert.deepEqual(value(`format_int(-${big}, 16)`), ['-10000000000000001']);
  assert.deepEqual(value('format_int(123456789123456789123456789, 10)'),
    ['123456789123456789123456789']);
});

test('format_int of other spellings rounds through a 64-bit float', () => {
  // OPA's big.Float has 64 bits of precision: these round before truncating.
  assert.deepEqual(value('format_int(0.99999999999999999999, 10)'), ['1']);
  assert.deepEqual(value('format_int(18446744073709551615.9, 10)'), ['18446744073709551616']);
  assert.deepEqual(value('format_int(1e100, 10)'),
    ['9999999999999999999669353532207342619498699019828496079271391541752018669482644324418977840117055488']);
  assert.deepEqual(value('format_int(12345678901234567890.5, 10)'), ['12345678901234567890']);
});

test('format_int base is matched by its text', () => {
  for (const base of ['199', '16.0', '1e1', '0', '-2', '3']) {
    fails(`format_int(255, ${base})`, 'eval_type_error',
      'format_int: operand 2 must be one of {2, 8, 10, 16}');
  }
  assert.deepEqual(value('format_int(255, 8 + 8)'), ['ff']);
});

test('format_int operand types are checked in order', () => {
  fails('format_int(input, 10)', 'eval_type_error',
    'format_int: operand 1 must be number but got string', { input: '"255"' });
  fails('format_int(255, input)', 'eval_type_error',
    'format_int: operand 2 must be number but got string', { input: '"16"' });
  fails('format_int(input, input)', 'eval_type_error',
    'format_int: operand 1 must be number but got boolean', { input: 'true' });
  fails('format_int(input, 10)', 'eval_type_error',
    'format_int: operand 1 must be number but got null', { input: 'null' });
});
