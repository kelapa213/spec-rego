// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves".
//
// Matches OPA v1.23.0 (v1/topdown/strings.go: builtinConcat, builtinSplit, builtinSplitN):
// - concat joins a string array (index order) or string set (ast.Compare order) with a delimiter,
//   validating operand 1 is string, operand 2 is one of {set, array}, and every element is string.
// - split splits a string by delimiter; an empty delimiter splits into Unicode code points
//   (returning [] for empty input), matching Go's strings.Split.
// - strings.split_n parses n via OPA's int64 rule (util.Atoi64: at most 19 chars after optional
//   '-', optional '.0...' tail, no exponent, within [-2^63, 2^63 - 1]) and returns the first n
//   parts when n > 0, the last |n| parts when n < 0, or [] when n == 0.

import { toBigInt } from '../core/number.js';
import { operandElementError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isString } from '../core/value.js';

const MIN_I64 = -9223372036854775808n;
const MAX_I64 = 9223372036854775807n;

function requireInt64(name, pos, raw) {
  const n = operandOf(name, pos, raw, 'number');
  const bodyLen = n.text.length - (n.text.startsWith('-') ? 1 : 0);
  const val = bodyLen <= 19 && !/[eE]/.test(n.text) ? toBigInt(n) : null;
  if (val === null || val < MIN_I64 || val > MAX_I64) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return val;
}

function splitParts(s, delim) {
  if (delim.length === 0) return s.length === 0 ? [] : [...s];
  return s.split(delim);
}

function concatBuiltin([rawDelim, rawColl]) {
  const delim = operandOf('concat', 1, rawDelim, 'string');
  const coll = operandOf('concat', 2, rawColl, 'set', 'array');
  const items = isArray(coll) ? coll : coll.values();
  const out = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!isString(item)) throw operandElementError('concat', 2, coll, item, 'string');
    out.push(item);
  }
  return out.join(delim);
}

function splitBuiltin([rawS, rawDelim]) {
  const s = operandOf('split', 1, rawS, 'string');
  const delim = operandOf('split', 2, rawDelim, 'string');
  return arrayOf(splitParts(s, delim));
}

function splitNBuiltin([rawS, rawDelim, rawN]) {
  const s = operandOf('strings.split_n', 1, rawS, 'string');
  const delim = operandOf('strings.split_n', 2, rawDelim, 'string');
  const n = requireInt64('strings.split_n', 3, rawN);
  if (n === 0n) return arrayOf();
  const parts = splitParts(s, delim);
  const len = BigInt(parts.length);
  if (n > 0n) return arrayOf(n >= len ? parts : parts.slice(0, Number(n)));
  const take = -n;
  return arrayOf(take >= len ? parts : parts.slice(parts.length - Number(take)));
}

defineBuiltin('concat', { fn: concatBuiltin });
defineBuiltin('split', { fn: splitBuiltin });
defineBuiltin('strings.split_n', { fn: splitNBuiltin });
