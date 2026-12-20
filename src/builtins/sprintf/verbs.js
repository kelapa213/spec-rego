// Which form each verb takes for each Go value OPA's sprintf builds (fmt/print.go printArg, fmtInteger, fmtFloat,
// fmtString, badVerb; math/big's (*Int).Format, Go 1.26). A close port of Go's fmt and math/big: Copyright The Go
// Authors, BSD-3-Clause licence.

import { fmtFloat } from './float.js';
import { bigStruct } from './reflect.js';

const UINT64 = 2n ** 64n;
const TYPE_NAMES = { int: 'int64', float: 'float64', string: 'string', big: '*big.Int' };

/** The Go type name of a value OPA passes fmt (reflect.TypeOf(arg).String()). */
export const goTypeName = (arg) => TYPE_NAMES[arg.kind];

/** badVerb: %!verb(type=value), the value printed as %v with the verb's flags. */
function badVerb(p, arg, verb) {
  p.erroring = true;
  p.out += `%!${verb}(${goTypeName(arg)}=`;
  printArg(p, arg, 'v');
  p.out += ')';
  p.erroring = false;
}

const INT_BASES = { v: 10, d: 10, b: 2, o: 8, O: 8, x: 16, X: 16 };

function fmtInt(p, arg, verb) {
  const v = arg.v;
  const base = INT_BASES[verb];
  if (base !== undefined) p.fmtInteger(v < 0n ? -v : v, v < 0n, base, verb, verb === 'X');
  else if (verb === 'c') p.fmtC(v < 0n ? v + UINT64 : v);
  else if (verb === 'q') p.fmtQc(v < 0n ? v + UINT64 : v);
  else if (verb === 'U') p.fmtUnicode(v < 0n ? v + UINT64 : v);
  else badVerb(p, arg, verb);
}

const FLOAT_FORMS = { v: ['g', -1], b: ['b', -1], g: ['g', -1], G: ['G', -1], x: ['x', -1], X: ['X', -1],
  f: ['f', 6], e: ['e', 6], E: ['E', 6], F: ['f', 6] };

function fmtFloatArg(p, arg, verb) {
  const form = FLOAT_FORMS[verb];
  if (form === undefined) badVerb(p, arg, verb);
  else fmtFloat(p, arg.v, form[0], form[1]);
}

function fmtStringArg(p, arg, verb) {
  const s = arg.v;
  if (verb === 'v') {
    if (p.f.sharpV) p.fmtQ(s);
    else p.fmtS(s);
  } else if (verb === 's') p.fmtS(s);
  else if (verb === 'x' || verb === 'X') p.fmtSx(s, verb === 'X');
  else if (verb === 'q') p.fmtQ(s);
  else badVerb(p, arg, verb);
}

const BIG_BASES = { b: 2, o: 8, O: 8, d: 10, s: 10, v: 10, x: 16, X: 16 };
const BIG_PREFIXES = { b: '0b', o: '0', x: '0x', X: '0X' };

function bigSign(f, x) {
  if (x < 0n) return '-';
  if (f.plus || f.plusV) return '+';
  return f.space ? ' ' : '';
}

/** (*big.Int).Format with the printer as its fmt.State. */
function fmtBig(p, x, verb) {
  const base = BIG_BASES[verb];
  if (base === undefined) {
    p.out += `%!${verb}(big.Int=${x})`;
    return;
  }
  const f = p.f;
  const sign = bigSign(f, x);
  let prefix = f.sharp || f.sharpV ? BIG_PREFIXES[verb] ?? '' : '';
  if (verb === 'O') prefix = '0o';
  let digits = (x < 0n ? -x : x).toString(base);
  if (verb === 'X') digits = digits.toUpperCase();
  let zeros = 0;
  if (f.precPresent && digits.length < f.prec) zeros = f.prec - digits.length;
  else if (f.precPresent && digits === '0' && f.prec === 0) return;
  let left = 0;
  let right = 0;
  const length = sign.length + prefix.length + zeros + digits.length;
  if (f.widPresent && length < f.wid) {
    const d = f.wid - length;
    if (f.minus) right = d;
    else if (f.zero && !f.precPresent) zeros = d;
    else left = d;
  }
  p.out += `${' '.repeat(left)}${sign}${prefix}${'0'.repeat(zeros)}${digits}${' '.repeat(right)}`;
}

function fmtBigArg(p, arg, verb) {
  if (p.erroring) bigStruct(p, arg.v);
  else if (verb === 'w') badVerb(p, arg, verb);
  else fmtBig(p, arg.v, verb);
}

const BY_KIND = { int: fmtInt, float: fmtFloatArg, string: fmtStringArg, big: fmtBigArg };

/** printArg: `arg` (as ../sprintf.js builds it) under `verb`. */
export function printArg(p, arg, verb) {
  if (verb === 'T') p.fmtS(TYPE_NAMES[arg.kind]);
  else if (verb === 'p' && arg.kind !== 'big') badVerb(p, arg, verb);
  else BY_KIND[arg.kind](p, arg, verb);
}
