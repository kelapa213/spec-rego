// L061-sprintf: sprintf(format, values), OPA's builtinSprintf (v1/topdown/strings.go). OPA hands Go's fmt.Sprintf one
// Go value per element of the array: a number whose text has a fraction or an exponent becomes a float64 (or, past
// float64's range, the number's text as a string), any other number an int64 when it fits and a *big.Int when not, a
// string itself, and every other value its Rego text (ast.Value String()) as a string, its strings quoted by Go 1.27's
// Unicode 17.0 tables (./sprintf/quote.js). The formatting is Go's, in ./sprintf/printf.js and its helpers.

import { RegoNumber } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { goSprintf } from './sprintf/printf.js';
import { printLaterRunes } from './sprintf/quote.js';
import './sprintf/leading-dot.js';

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

// util.Atoi64 of an integer text: its value when the text has at most 19 characters past the sign and the value fits
// an int64, else null.
function atoi64(text) {
  const digits = text.startsWith('-') ? text.slice(1) : text;
  if (digits.length === 0 || digits.length > 19) return null;
  const v = BigInt(text);
  return v < INT64_MIN || v > INT64_MAX ? null : v;
}

/** The Go value OPA passes fmt for the Rego number of `text`: {kind: 'float'|'int'|'big'|'string', v}. */
function numberArg(text) {
  if (/[.eE]/.test(text)) {
    const f = Number(text);
    return Number.isFinite(f) ? { kind: 'float', v: f } : { kind: 'string', v: text };
  }
  const i = atoi64(text);
  return i === null ? { kind: 'big', v: BigInt(text) } : { kind: 'int', v: i };
}

function goArg(value) {
  if (typeof value === 'string') return { kind: 'string', v: value };
  if (value instanceof RegoNumber) return numberArg(value.text);
  return { kind: 'string', v: printLaterRunes(textOf(value)) };
}

function sprintf([format, values], { name }) {
  operandOf(name, 1, format, 'string');
  operandOf(name, 2, values, 'array');
  return goSprintf(format, values.map(goArg));
}

defineBuiltin('sprintf', { fn: sprintf });
