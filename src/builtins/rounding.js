// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's arithUnary builtins (topdown/arithmetic.go). A number whose text util.Atoi64 reads as an int in the int32
// window (digits, a point followed by zeros only: `3`, `-3.00`) is answered as an int: its magnitude for abs, itself
// for the others. Any other number goes through Go's math/big.Float, read at 64 bits (builtins.NumberToFloat):
//
// - abs drops the sign, keeping the precision;
// - round adds 0.5 away from zero (at 64 bits), then truncates to an integer; ceil and floor truncate and step up or
//   down when the truncation was below or above the value;
// - the integer is then a big.Float again (SetInt: at least 64 bits, or the integer's bit length), and the result is
//   FloatToNumber's text of the float: 'f' for an integer value, else the shortest 'g' (L038-arith's format).
//
// A non-number is eval_type_error `<name>: operand 1 must be number but got <type>`.

import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { add, bitLen, fromParts, parseFloat, sub } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

const SMALL = /^(-?)([0-9]+)(?:\.0*)?$/;
const WINDOW = 2n ** 31n;
const HALF = fromParts(1n, -1, 53);

// The int of the int32 window that `text` is, as util.Atoi64 reads it, or null.
function smallInt(text) {
  const m = SMALL.exec(text);
  if (m === null || text.length - m[1].length > 19) return null;
  const i = BigInt(m[1] + m[2]);
  return i >= -WINDOW && i < WINDOW ? i : null;
}

// big.Float.Int: the float truncated towards zero, and whether that is below (-1), at (0) or above (1) its value.
function truncate(f) {
  const magnitude = f.e >= 0 ? f.m << BigInt(f.e) : f.m >> BigInt(-f.e);
  const exact = f.e >= 0 || magnitude << BigInt(-f.e) === f.m;
  const i = f.neg ? -magnitude : magnitude;
  if (exact) return { i, accuracy: 0 };
  return { i, accuracy: f.neg ? 1 : -1 };
}

// The text of the integer `i` as FloatToNumber writes big.Float.SetInt(i).
const intText = (i) => floatText(fromParts(i, 0, Math.max(64, bitLen(i < 0n ? -i : i))));

const FLOAT = {
  abs: (f) => floatText({ ...f, neg: false }),
  round: (f) => intText(truncate(f.neg ? sub(f, HALF) : add(f, HALF)).i),
  ceil: (f) => {
    const { i, accuracy } = truncate(f);
    return intText(accuracy < 0 ? i + 1n : i);
  },
  floor: (f) => {
    const { i, accuracy } = truncate(f);
    return intText(accuracy > 0 ? i - 1n : i);
  },
};

function unary(name) {
  return ([x]) => {
    const { text } = operandOf(name, 1, x, 'number');
    const i = smallInt(text);
    if (i !== null) return num(name === 'abs' && i < 0n ? -i : i);
    return num(FLOAT[name](parseFloat(text)));
  };
}

for (const name of ['abs', 'ceil', 'floor', 'round']) defineBuiltin(name, { fn: unary(name) });
