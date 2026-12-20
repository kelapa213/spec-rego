// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// Concatenation is the plain join of two arrays, elements untouched. A slice takes integer bounds, clamps a
// negative start up to zero and a stop past the end down to the length, and answers the empty array whenever
// the clamped window is empty or backwards; negative bounds never count from the end here. OPA settles the
// start before it even looks at the stop, so a start at or past the length answers [] even when the stop is
// a fraction or no number at all, and that order is kept below because strict cases can tell the difference.
//
// What counts as an integer bound is narrower than "a number with an integer value". OPA reads the bound's
// text as a signed 64-bit integer, allowing a decimal point only when zeros follow it and at most nineteen
// characters after the sign. That is why 2.0 slices fine while 2e0, 1.000000000000000000 (twenty characters)
// and 9223372036854775808 all fail as floating-point numbers, and why the check below works on the text
// rather than on the value.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

const MIN_INT64 = -(2n ** 63n);
const MAX_INT64 = 2n ** 63n - 1n;
const INTEGER_TEXT = /^(-?)([0-9]+)(?:\.0+)?$/;

/** The bound at `pos` as a bigint, or OPA's type error when its text is no 64-bit integer (see the header). */
function bound(pos, value) {
  operandOf('array.slice', pos, value, 'number');
  const m = INTEGER_TEXT.exec(value.text);
  const text = value.text.startsWith('-') ? value.text.slice(1) : value.text;
  if (m === null || text.length > 19) {
    throw operandError('array.slice', pos, 'must be integer number but got floating-point number');
  }
  const n = BigInt(m[1] + m[2]);
  if (n < MIN_INT64 || n > MAX_INT64) {
    throw operandError('array.slice', pos, 'must be integer number but got floating-point number');
  }
  return n;
}

function concat(args) {
  const left = operandOf('array.concat', 1, args[0], 'array');
  const right = operandOf('array.concat', 2, args[1], 'array');
  return arrayOf([...left, ...right]);
}

function slice(args) {
  const items = operandOf('array.slice', 1, args[0], 'array');
  const length = BigInt(items.length);
  let start = bound(2, args[1]);
  // Past the end the answer is settled, and OPA never reads the stop in that case.
  if (start >= length) return arrayOf([]);
  if (start < 0n) start = 0n;
  let stop = bound(3, args[2]);
  if (stop > length) stop = length;
  if (stop <= start) return arrayOf([]);
  return arrayOf(items.slice(Number(start), Number(stop)));
}

defineBuiltin('array.concat', { fn: concat });
defineBuiltin('array.slice', { fn: slice });
