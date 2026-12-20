// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh over arbitrary-precision
// integers. Its row is in DESIGN.md "Leaves".
//
// OPA's bits builtins (v1/topdown/bits.go) are math/big.Int's And, Or, Xor, Not, Lsh and Rsh, whose negative
// values behave as two's complement without a width, as JavaScript's bigint operators do. The operands go
// through builtins.BigIntOperand, so any integer-valued number counts, however large. A shift count is
// refused when negative and otherwise read as a uint64, so a count past 2^64 wraps to its low 64 bits.

import { decimalOf, num } from '../core/number.js';
import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

// builtins.BigIntOperand: the exact integer a value is, or its refusal in OPA's words.
function integerOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'integer');
  const d = decimalOf(value);
  if (d.sign === 0) return 0n;
  const zeros = d.exp - BigInt(d.digits.length);
  if (zeros < 0n) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** zeros;
}

const binary = (name, op) => ([a, b]) => num(op(integerOperand(name, 1, a), integerOperand(name, 2, b)));

function shift(name, [a, b], left) {
  const value = integerOperand(name, 1, a);
  const count = integerOperand(name, 2, b);
  if (count < 0n) {
    throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
  }
  const places = BigInt.asUintN(64, count);
  if (!left && places > BigInt(value.toString(2).length) + 1n) return num(value < 0n ? -1n : 0n);
  return num(left ? value << places : value >> places);
}

defineBuiltin('bits.and', { fn: binary('bits.and', (a, b) => a & b) });
defineBuiltin('bits.or', { fn: binary('bits.or', (a, b) => a | b) });
defineBuiltin('bits.xor', { fn: binary('bits.xor', (a, b) => a ^ b) });
defineBuiltin('bits.negate', { fn: ([a]) => num(~integerOperand('bits.negate', 1, a)) });
defineBuiltin('bits.lsh', { fn: (args) => shift('bits.lsh', args, true) });
defineBuiltin('bits.rsh', { fn: (args) => shift('bits.rsh', args, false) });
