// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
// OPA v1.23.0, probed against the binary: both take a string, remove every '"' from it,
// refuse any ASCII space ("spaces not allowed in resource strings"), then split it into an
// amount and a unit. The amount is the longest prefix of digits, '.', '+' and '-', with an
// 'e'/'E' joining it only when a digit, '+' or '-' follows (so "1e" is 1 exa, "1e3" is 1000,
// "1e+K" has amount "1e+"); the rest is the unit. An empty amount is "no amount provided"
// (bytes: "no byte amount provided") before the unit is looked at. A well-formed amount
// ([+-]? (digits [.digits] | .digits) [eE [+-] digits], so ".5", "5.", "5.e3" stand and
// ".", "1.2.3", "++5" do not) whose magnitude is outside the open interval
// (2^-100001 - 2^-100066, 2^100000 - 2^99935) -- the values that round to a 64-bit float
// of exponent -100001..99999, ties at either end refused, zero excepted -- is
// "exponent too large", before the unit is looked at; then an unrecognised unit is
// "unit <unit> not recognized" (bytes: "byte unit ..."), and only then a malformed amount
// is "could not parse amount to a number" (bytes: "... byte amount ..."). Every such
// message carries the builtin's name twice, as OPA's does. A wrong operand type is the
// usual eval_type_error. Non-strict, any of these leaves the call undefined.
//
// Units. units.parse: "" is 1, "m" is milli, k/K, M, G/g, T/t, P/p, E/e are 1000^1..6 and
// ki/Ki, Mi/mi, Gi/gi, Ti/ti, Pi/pi, Ei/ei are 1024^1..6. The unit is normalised by keeping
// its first byte and Go-lowering the rest (so "KI" and "kI" are Ki, "KB" is reported as
// "Kb", "M" mega and "m" milli stay apart, a second-letter "İ" lowers to "i" and stands,
// and a unit starting with a non-ASCII character is reported as one U+FFFD per UTF-8 byte
// of that character, the byte slice splitting it). units.parse_bytes: the whole unit is
// Go-lowered and k/kb, ki/kib, m/mb, mi/mib, ... e/eb, ei/eib are the same decimal and
// binary families (m is mega here, "b" alone is no unit, "K" lowers to "k" and stands).
//
// Values. The amount is exact. units.parse multiplies it by the unit exactly, except
// milli, whose multiplier is the float64 0.001 as an exact fraction
// (1152921504606847/1152921504606846976, so 1000m is 1.0000000000 and 1e20m carries the
// float64 error in its digits). An integer product prints as an integer; any other
// product prints with exactly ten digits after the point, rounded half away from zero
// (1.5 is "1.5000000000", 1e-11 is "0.0000000000", -1e-11 is "-0.0000000000").
// units.parse_bytes instead rounds the amount to a 64-bit float (ToNearestEven, the
// arithmetic leaf's parseF64), multiplies by the unit in 64-bit floats, and truncates
// toward zero (1.1KiB is 1126, -1.9 is -1, 1e30 is 1000000000000000000024696061952 and
// 1e30KB is 1000000000000000000040638980554752, the amount's rounding carried through
// the multiplication, 0.99999999999999999999 is 1).

import { num } from '../core/number.js';
import { operandOf, builtinError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { parseF64, mulF64 } from '../core/float64.js';

const MILLI = [1152921504606847n, 1152921504606846976n];
const PARSE_UNITS = new Map([['', [1n, 1n]], ['m', MILLI]]);
const BYTE_UNITS = new Map([['', 1n]]);

for (let i = 0; i < 6; i += 1) {
  const letter = 'kmgtpe'[i];
  const upper = letter.toUpperCase();
  const dec = 1000n ** BigInt(i + 1);
  const bin = 1024n ** BigInt(i + 1);
  if (letter !== 'm') PARSE_UNITS.set(letter, [dec, 1n]);
  PARSE_UNITS.set(upper, [dec, 1n]);
  PARSE_UNITS.set(`${letter}i`, [bin, 1n]);
  PARSE_UNITS.set(`${upper}i`, [bin, 1n]);
  BYTE_UNITS.set(letter, dec);
  BYTE_UNITS.set(`${letter}b`, dec);
  BYTE_UNITS.set(`${letter}i`, bin);
  BYTE_UNITS.set(`${letter}ib`, bin);
}

// Go's strings.ToLower, rune by rune: the simple case mapping, no context (a final
// Sigma is σ, never ς) and U+0130 lowers to plain "i", which JavaScript expands.
function goLower(s) {
  return [...s].map((ch) => (ch === 'İ' ? 'i' : ch.toLowerCase())).join('');
}

// units.parse's unit normalisation: first byte kept, the rest Go-lowered. A first
// character outside ASCII is split by that byte slice, so each of its UTF-8 bytes
// surfaces as U+FFFD in the reported unit.
function normalizeParse(unit) {
  if (unit === '') return '';
  const first = [...unit][0];
  const rest = goLower(unit.slice(first.length));
  const cp = first.codePointAt(0);
  if (cp < 128) return first + rest;
  return '�'.repeat(cp < 2048 ? 2 : cp < 65536 ? 3 : 4) + rest;
}

// The amount/unit split: digits, '.', '+' and '-' belong to the amount, and an
// 'e'/'E' does too when a digit, '+' or '-' follows it; anything else starts the unit.
function splitAmount(s) {
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if ((c >= '0' && c <= '9') || c === '.' || c === '+' || c === '-') i += 1;
    else if ((c === 'e' || c === 'E') && i + 1 < s.length && /[0-9+-]/.test(s[i + 1])) i += 1;
    else break;
  }
  return [s.slice(0, i), s.slice(i)];
}

const AMOUNT = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;

// The amount's exact decimal {neg, digits, exp, floor, zero}: the value is
// (-1)^neg * digits * 10^exp, digits significant (no leading or trailing zero),
// floor its floor log10. Null when the amount is no number. An exponent literal too
// long to matter saturates past any string length, which the magnitude check refuses
// (a zero amount stands whatever its exponent).
function parseAmount(text) {
  const m = AMOUNT.exec(text);
  if (m === null) return null;
  const frac = m[3] ?? m[4] ?? '';
  const all = ((m[2] ?? '') + frac).replace(/^0+/, '');
  if (all === '') return { neg: false, digits: '', exp: 0, floor: 0, zero: true };
  const digits = all.replace(/0+$/, '');
  const trailing = all.length - digits.length;
  let exponent = 0;
  if (m[5] !== undefined) {
    const raw = m[5].replace(/^([+-]?)0+(?=[0-9])/, '$1');
    const cap = text.length + 50000;
    exponent = raw.replace(/^[+-]/, '').length > 15 ? (raw.startsWith('-') ? -cap : cap) : Number(raw);
  }
  const exp = exponent - frac.length + trailing;
  return { neg: m[1] === '-', digits, exp, floor: exp + digits.length - 1, zero: false };
}

let upperDigits = null;
let lowerDigits = null;

// Compare a significant-digit sequence with a threshold's, both read as 0.<digits>
// at the same decimal position: -1, 0 or 1.
function compareDigits(digits, threshold) {
  const len = Math.max(digits.length, threshold.length);
  for (let i = 0; i < len; i += 1) {
    const a = digits[i] ?? '0';
    const b = threshold[i] ?? '0';
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
}

// Whether a nonzero amount's magnitude is outside (2^-100001 - 2^-100066,
// 2^100000 - 2^99935): only the two boundary decimal positions need the exact
// threshold digit sequences (the lower one's is (2^65 - 1) * 5^100066, the digits
// of (2^65 - 1)/2^100066 after its first significant digit).
function exponentTooLarge(amount) {
  if (amount.zero || amount.floor < -30104 || amount.floor > 30102) return !amount.zero;
  if (amount.floor === 30102) {
    if (upperDigits === null) upperDigits = (2n ** 100000n - 2n ** 99935n).toString();
    return compareDigits(amount.digits, upperDigits) >= 0;
  }
  if (amount.floor === -30104) {
    if (lowerDigits === null) lowerDigits = ((2n ** 65n - 1n) * 5n ** 100066n).toString();
    return compareDigits(amount.digits, lowerDigits) <= 0;
  }
  return false;
}

// units.parse's number: the exact product amount * num/den, as an integer text when
// it is an integer, else with ten digits after the point, half away from zero.
function parseValue(amount, [multNum, multDen]) {
  if (amount.zero) return num(0);
  const base = BigInt(amount.digits) * multNum;
  let numerator;
  let denominator;
  if (amount.exp >= 0) {
    numerator = base * 10n ** BigInt(amount.exp);
    denominator = multDen;
  } else {
    numerator = base;
    denominator = multDen * 10n ** BigInt(-amount.exp);
  }
  const sign = amount.neg ? '-' : '';
  if (numerator % denominator === 0n) return num(`${sign}${numerator / denominator}`);
  const scaled = numerator * 10000000000n;
  let rounded = scaled / denominator;
  if (2n * (scaled % denominator) >= denominator) rounded += 1n;
  const text = rounded.toString().padStart(11, '0');
  return num(`${sign}${text.slice(0, -10)}.${text.slice(-10)}`);
}

// units.parse_bytes's number: the amount as a 64-bit float, multiplied by the unit
// as a 64-bit float, truncated toward zero.
function bytesValue(amount, mult) {
  if (amount.zero) return num(0);
  const a = parseF64(num(`${amount.neg ? '-' : ''}${amount.digits}e${amount.exp}`));
  const f = mulF64(a, parseF64(num(mult.toString())));
  const magnitude = f.exp >= 0n ? f.mant << f.exp : f.mant >> -f.exp;
  return num(f.neg ? -magnitude : magnitude);
}

function parseUnit(name, value, bytes) {
  operandOf(name, 1, value, 'string');
  const s = value.replaceAll('"', '');
  const fail = (message) => {
    throw builtinError(name, `${name}: ${message}`);
  };
  if (s.includes(' ')) fail('spaces not allowed in resource strings');
  const [amountText, unit] = splitAmount(s);
  if (amountText === '') fail(`no ${bytes ? 'byte ' : ''}amount provided`);
  const amount = parseAmount(amountText);
  if (amount !== null && exponentTooLarge(amount)) fail('exponent too large');
  const normalized = bytes ? goLower(unit) : normalizeParse(unit);
  const mult = (bytes ? BYTE_UNITS : PARSE_UNITS).get(normalized);
  if (mult === undefined) fail(`${bytes ? 'byte unit' : 'unit'} ${normalized} not recognized`);
  if (amount === null) fail(`could not parse ${bytes ? 'byte ' : ''}amount to a number`);
  return bytes ? bytesValue(amount, mult) : parseValue(amount, mult);
}

defineBuiltin('units.parse', { fn: ([value]) => parseUnit('units.parse', value, false) });
defineBuiltin('units.parse_bytes', { fn: ([value]) => parseUnit('units.parse_bytes', value, true) });
