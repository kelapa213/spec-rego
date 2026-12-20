// L041-to-number: to_number, format_int. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's two conversions (topdown/casts.go builtinToNumber, topdown/strings.go
// builtinFormatInt), with their exact edges:
//
// - to_number: null and false are 0, true is 1, a number is itself (its text kept). A string is
//   first refused, as an operand type error (`to_number: operand 1 must be valid number string but
//   got string`), when stripping every leading '+'/'-' and lower-casing leaves "inf", "infinity"
//   or "nan" -- so "--inf" and "+-NaN" are that error too. Otherwise Go's strconv.ParseFloat(s, 64)
//   decides: a syntax error or an overflow past float64 is the builtin error
//   `to_number: strconv.ParseFloat: parsing "<s>": invalid syntax` (or `value out of range`), while
//   an underflow to zero is no error. ParseFloat's grammar is Go's float literal grammar, decimal
//   and hexadecimal (`0x1.8p1`), underscores between digits included. A string that passes is the
//   number's own text, exactly (`to_number("-42.0")` is -42.0, a 30-digit integer string keeps
//   every digit), subject to ast.NumberChecked: an exponent form whose value, read as a big.Float,
//   falls below 2^-100001 is `to_number: invalid number: number too big`. The few ParseFloat
//   spellings that are not JSON number text (`+42`, `.5`, `5.`, `042`, `1_000`, hex floats) have
//   no RegoNumber text here, so they are written in the nearest JSON spelling of the same exact
//   value. Any other operand type is `to_number: operand 1 must be one of {null, boolean, number,
//   string} but got array` (and likewise object/set).
//
// - format_int(number, base): both operands must be numbers, checked in order, and the base is
//   matched by its text, exactly "2", "8", "10" or "16" -- 16.0 and 1e1 are the enum error
//   `format_int: operand 2 must be one of {2, 8, 10, 16}`, as is 199. An input written as a plain
//   integer is formatted exactly at any size (18446744073709551617 in base 16 is
//   "10000000000000001"). Any other input (15.9, -15.9, 1e3) goes through OPA's big.Float of
//   64-bit precision, rounded to nearest even, then truncated toward zero: 15.9 is "f" in base 16,
//   -15.9 is "-f", and a long fraction can round up across an integer boundary, as OPA's does.
//
// Whether an error stops the query or only leaves the call undefined is the evaluator's business,
// as everywhere.

import { decimalOf, isNumberText, num } from '../core/number.js';
import { builtinError, operandEnumError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { isNumber } from '../core/value.js';

// A run of digits with single underscores between them, as Go's float literals allow.
const DIGITS = '[0-9](?:_?[0-9])*';
const HEX_DIGITS = '[0-9a-fA-F](?:_?[0-9a-fA-F])*';
const DECIMAL_RE = new RegExp(
  `^([+-]?)(?:(${DIGITS})(?:\\.(${DIGITS})?)?|\\.(${DIGITS}))(?:[eE]([+-]?${DIGITS}))?$`,
);
const HEX_RE = new RegExp(
  `^([+-]?)0[xX](?:_?(${HEX_DIGITS})(?:\\.(${HEX_DIGITS})?)?|\\.(${HEX_DIGITS}))[pP]([+-]?${DIGITS})$`,
);
const strip = (s) => (s === undefined ? '' : s.replaceAll('_', ''));

// Go's strconv.ParseFloat grammar: the parsed shape of `s`, or null for a syntax error. A decimal
// shape is {sign, whole, frac, exp} (digit strings, exp a bigint); a hex shape is
// {sign, mantissa, exp2} with value sign * mantissa * 2^exp2, mantissa a bigint.
function parseGoFloat(s) {
  if (/^[+-]?0[xX]/.test(s)) {
    const m = HEX_RE.exec(s);
    if (m === null) return null;
    const whole = strip(m[2]);
    const frac = strip(m[3] ?? m[4]);
    return {
      hex: true,
      sign: m[1] === '-' ? -1 : 1,
      mantissa: BigInt(`0x${whole + frac}`),
      exp2: BigInt(strip(m[5])) - BigInt(4 * frac.length),
    };
  }
  const m = DECIMAL_RE.exec(s);
  if (m === null) return null;
  return {
    hex: false,
    sign: m[1] === '-' ? -1 : 1,
    whole: strip(m[2]),
    frac: strip(m[3] ?? m[4]),
    exp: m[5] === undefined ? 0n : BigInt(strip(m[5])),
    expText: m[5],
  };
}

// Whether the parsed value overflows float64: ParseFloat's ErrRange, more than half an ULP past
// the largest finite double (underflow is never an error). The decimal side is the same IEEE
// rounding JavaScript's Number does; the hex side compares against 2^1024 - 2^970 exactly.
function overflows(s, parsed) {
  if (!parsed.hex) return !Number.isFinite(Number(s.replaceAll('_', '')));
  if (parsed.mantissa === 0n) return false;
  const bits = BigInt(parsed.mantissa.toString(2).length) + parsed.exp2;
  if (bits > 1025n) return true;
  if (bits < 1024n) return false;
  const threshold = 2n ** 1024n - 2n ** 970n;
  return parsed.exp2 >= 0n
    ? parsed.mantissa << parsed.exp2 >= threshold
    : parsed.mantissa >= threshold << -parsed.exp2;
}

// ast.NumberChecked's exponent bound, for a string holding an 'e'/'E': the value, rounded to a
// 64-bit big.Float, must not fall below 2^-100001. (Above the bound is unreachable here:
// ParseFloat has already refused anything past float64, and a zero mantissa is in range.)
function exponentTooBig(s, parsed) {
  const at = s.search(/[eE]/);
  if (at < 0) return false;
  const tail = s.slice(at + 1);
  if (/^[+-]?[0-9]+$/.test(tail)) {
    const exp = BigInt(tail);
    const fits = exp <= 9223372036854775807n && exp >= -9223372036854775808n;
    if (fits && BigInt(at) + (exp < 0n ? -exp : exp) <= 25000n) return false;
  }
  return belowBound(parsed);
}

// Whether |value|, rounded to 64 significant bits, is below 2^-100001 -- that is, the exact value
// is below 2^-100001 * (1 - 2^-65), the point where rounding would carry it up to the bound.
function belowBound(parsed) {
  if (parsed.hex) {
    if (parsed.mantissa === 0n) return false;
    const top = BigInt(parsed.mantissa.toString(2).length) - 1n + parsed.exp2;
    if (top >= -100000n) return false;
    if (top < -100002n) return true;
    // value < (2^65 - 1) / 2^100066, cross-multiplied.
    const shift = parsed.exp2 + 100066n;
    return shift >= 0n
      ? parsed.mantissa << shift < 2n ** 65n - 1n
      : parsed.mantissa < (2n ** 65n - 1n) << -shift;
  }
  const digits = (parsed.whole + parsed.frac).replace(/^0+/, '');
  if (digits === '') return false;
  const order = parsed.exp - BigInt(parsed.frac.length) + BigInt(digits.length);
  if (order > -30102n) return false; // |value| >= 10^-30102, well above the bound
  if (order < -30104n) return true; // |value| < 10^-30104, well below it
  const k = parsed.exp - BigInt(parsed.frac.length);
  return BigInt(digits) * 2n ** 100066n < (2n ** 65n - 1n) * 10n ** -k;
}

// The JSON number text of a parsed decimal string that is not already JSON text (`+42`, `.5`,
// `042`, `1_000.50`): the same digits and exponent, in JSON spelling.
function decimalText(parsed) {
  const sign = parsed.sign < 0 ? '-' : '';
  const whole = parsed.whole.replace(/^0+(?=[0-9])/, '') || '0';
  const frac = parsed.frac === '' ? '' : `.${parsed.frac}`;
  const exp = parsed.expText === undefined ? '' : `e${strip(parsed.expText)}`;
  return `${sign}${whole}${frac}${exp}`;
}

// The exact decimal text of a parsed hex float: mantissa * 2^exp2, written plainly when it is an
// integer and in exponent form otherwise. A value too small to write out (past some 200,000 binary
// places) is written as signed zero; OPA keeps the hex text itself, which no RegoNumber holds.
function hexText(parsed) {
  const sign = parsed.sign < 0 ? '-' : '';
  if (parsed.mantissa === 0n) return `${sign}0`;
  if (parsed.exp2 >= 0n) return sign + (parsed.mantissa << parsed.exp2).toString();
  const places = -parsed.exp2;
  if (places > 200000n) return `${sign}0`;
  const raw = (parsed.mantissa * 5n ** places).toString();
  const digits = raw.replace(/0+$/, '');
  const point = BigInt(raw.length) - places;
  if (point > 0n) {
    const whole = digits.slice(0, Number(point)).padEnd(Number(point), '0');
    const frac = digits.slice(Number(point));
    return frac === '' ? sign + whole : `${sign}${whole}.${frac}`;
  }
  const mantissa = digits.length === 1 ? digits : `${digits[0]}.${digits.slice(1)}`;
  return `${sign}${mantissa}e${point - 1n}`;
}

function numberFromString(s, value) {
  const lowered = s.replace(/^[+-]+/, '').toLowerCase();
  if (lowered === 'inf' || lowered === 'infinity' || lowered === 'nan') {
    throw operandTypeError('to_number', 1, value, 'valid number string');
  }
  const parsed = parseGoFloat(s);
  if (parsed === null) {
    throw builtinError('to_number', `strconv.ParseFloat: parsing ${quote(s)}: invalid syntax`);
  }
  if (overflows(s, parsed)) {
    throw builtinError('to_number', `strconv.ParseFloat: parsing ${quote(s)}: value out of range`);
  }
  if (exponentTooBig(s, parsed)) {
    throw builtinError('to_number', 'invalid number: number too big');
  }
  if (isNumberText(s)) return num(s);
  return num(parsed.hex ? hexText(parsed) : decimalText(parsed));
}

/** `to_number(x)`: null/false 0, true 1, a number itself, a numeric string its number. */
function toNumber([value]) {
  if (value === null || value === false) return num('0');
  if (value === true) return num('1');
  if (isNumber(value)) return value;
  if (typeof value === 'string') return numberFromString(value, value);
  throw operandTypeError('to_number', 1, value, 'null', 'boolean', 'number', 'string');
}

// The exact rational coeff * 10^exp10 against 2^power: -1, 0 or 1.
function compareToPowerOfTwo(coeff, exp10, power) {
  let left = coeff;
  let right = 1n;
  if (exp10 >= 0n) left *= 10n ** exp10;
  else right *= 10n ** -exp10;
  if (power >= 0n) right <<= power;
  else left <<= -power;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

// coeff * 10^exp10 (coeff > 0) rounded to a 64-bit significand, to nearest even, as OPA's
// big.Float does, then truncated to an integer: the magnitude format_int prints for a
// non-integer spelling.
function roundedTrunc(coeff, exp10) {
  // The binary exponent: value lies in [2^e, 2^(e+1)). Estimated from the decimal order, then
  // settled exactly; the estimate is never off by more than a step or two.
  const order = Number(exp10) + coeff.toString().length;
  let e = BigInt(Math.floor((order - 1) * Math.log2(10)));
  while (compareToPowerOfTwo(coeff, exp10, e) < 0) e -= 1n;
  while (compareToPowerOfTwo(coeff, exp10, e + 1n) >= 0) e += 1n;
  // The 64-bit significand: round(value / 2^(e-63)), ties to even.
  let numerator = coeff;
  let denominator = 1n;
  if (exp10 >= 0n) numerator *= 10n ** exp10;
  else denominator *= 10n ** -exp10;
  const shift = e - 63n;
  if (shift >= 0n) denominator <<= shift;
  else numerator <<= -shift;
  let significand = numerator / denominator;
  const twiceRemainder = (numerator % denominator) * 2n;
  if (twiceRemainder > denominator
    || (twiceRemainder === denominator && significand % 2n === 1n)) significand += 1n;
  if (significand === 2n ** 64n) {
    significand >>= 1n;
    e += 1n;
  }
  const places = e - 63n;
  return places >= 0n ? significand << places : significand >> -places;
}

const BASES = { 2: 2, 8: 8, 10: 10, 16: 16 };

/** `format_int(number, base)`: the truncated integer in base 2, 8, 10 or 16, by the base's text. */
function formatInt([input, base]) {
  operandOf('format_int', 1, input, 'number');
  operandOf('format_int', 2, base, 'number');
  const radix = BASES[base.text];
  if (radix === undefined) throw operandEnumError('format_int', 2, '2', '8', '10', '16');
  if (/^-?[0-9]+$/.test(input.text)) return BigInt(input.text).toString(radix);
  const d = decimalOf(input);
  if (d.sign === 0) return '0';
  // Below this order the truncated integer is certainly zero, rounding included.
  if (d.exp < -20n) return '0';
  const coeff = BigInt(d.digits);
  const magnitude = roundedTrunc(coeff, d.exp - BigInt(d.digits.length));
  return (BigInt(d.sign) * magnitude).toString(radix);
}

defineBuiltin('to_number', { fn: toNumber });
defineBuiltin('format_int', { fn: formatInt });
