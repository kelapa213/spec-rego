// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinSum and builtinProduct (topdown/aggregates.go) over an array (in order) or a set (in set order).
// When every element is a number of integer value (`1.0` and `1e3` are: builtins.NumberToInt), the result is the exact
// integer (exactIntAccumulate; sum's int fast path gives the same). Otherwise the elements go through big.Float,
// the first non-number being `<name>: operand 1 must be <array|set> of numbers but got <array|set> containing <type>`:
// sum adds into a float whose precision becomes 64 bits on its first addition, while product multiplies into
// big.NewFloat(1), which keeps that constant's 53 bits, so every product is rounded to a double's precision. The
// result prints as FloatToNumber writes it (L038-arith's arith/format.js).

import { isInteger, num, toBigInt } from '../core/number.js';
import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isSet } from '../core/value.js';
import { add, fromParts, mul, parseFloat } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

// The exact integer of `n`, or null when it is not a number of integer value.
const exactInt = (n) => (isNumber(n) && isInteger(n) ? toBigInt(n) : null);

function aggregate(name, x, op) {
  if (!isArray(x) && !isSet(x)) throw operandTypeError(name, 1, x, 'set', 'array');
  const elems = isArray(x) ? x : x.values();
  const ints = elems.map(exactInt);
  if (ints.every((i) => i !== null)) return num(ints.reduce(op.exact, op.init));
  let acc = op.start;
  for (const e of elems) {
    if (!isNumber(e)) throw operandElementError(name, 1, x, e, 'number');
    acc = op.float(acc, parseFloat(e.text));
  }
  return num(floatText(acc));
}

const SUM = { init: 0n, exact: (a, b) => a + b, start: fromParts(0n, 0, 64), float: (a, f) => add(a, f) };
const PRODUCT = { init: 1n, exact: (a, b) => a * b, start: fromParts(1n, 0, 53), float: (a, f) => mul(a, f, 53) };

defineBuiltin('sum', { fn: ([x]) => aggregate('sum', x, SUM) });
defineBuiltin('product', { fn: ([x]) => aggregate('product', x, PRODUCT) });
