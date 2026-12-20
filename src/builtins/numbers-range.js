// L040-numbers-range: numbers.range and numbers.range_step. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/numbers.go converts each operand with builtins.BigIntOperand: a non-number is refused as not an
// integer, and a fractional number as floating-point; both are eval_type_error. An integer can be written with a
// decimal point or exponent (`1.0`, `1e3`). The range is inclusive in both directions: ascending when start <= stop,
// descending when start > stop, by the positive step. A non-positive step is an eval_builtin_error. Every result
// element is printed as an exact integer, never as a float.

import { num, isInteger, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber } from '../core/value.js';

const integerOperand = (name, pos, value) => {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'integer');
  if (!isInteger(value)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  const i = toBigInt(value);
  if (i === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return i;
};

function rangeArray(start, stop, step) {
  const out = [];
  if (start <= stop) {
    for (let i = start; i <= stop; i += step) out.push(num(i));
  } else {
    for (let i = start; i >= stop; i -= step) out.push(num(i));
  }
  return arrayOf(out);
}

function range([first, last]) {
  const name = 'numbers.range';
  const start = integerOperand(name, 1, first);
  const stop = integerOperand(name, 2, last);
  return rangeArray(start, stop, 1n);
}

function rangeStep([first, last, increment]) {
  const name = 'numbers.range_step';
  const start = integerOperand(name, 1, first);
  const stop = integerOperand(name, 2, last);
  const step = integerOperand(name, 3, increment);
  if (step <= 0n) throw builtinError(name, `${name}: step must be a positive integer`);
  return rangeArray(start, stop, step);
}

defineBuiltin('numbers.range', { fn: range });
defineBuiltin('numbers.range_step', { fn: rangeStep });
