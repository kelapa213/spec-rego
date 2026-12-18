// L061-sprintf: sprintf, Go's fmt.Sprintf over Rego values. OPA converts each argument before
// fmt sees it: a string stays a string, every other non-number becomes the string of its Rego
// text (so %t of true is a bad verb on the string "true"), and a number becomes an int64 when
// its text is an integer that fits, a *big.Int when it is a larger integer, a float64 otherwise,
// or its own text when it overflows a float64 (2e308). The directive grammar is Go's: flags,
// width, precision, an explicit [n] index before a * or the verb, and Go's own error spellings
// (%!d(MISSING), %!d(BADINDEX), %!(BADWIDTH), %!(EXTRA ...)) in the result, never a throw;
// only a wrong operand type throws, as every builtin's does.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { isNumber } from '../core/value.js';
import './sprintf/check.js';
import { floatBody, partsOf } from './sprintf/float.js';
import { formatInt, formatString, formatStringHex, formatUnicode, pad, padSigned, quoteRune, quoteString, runeChar } from './sprintf/text.js';

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/** One argument as fmt receives it: {kind, value, type} with type Go's %T name. */
function convert(v) {
  if (typeof v === 'string') return { kind: 'string', value: v, type: 'string' };
  if (!isNumber(v)) return { kind: 'string', value: textOf(v), type: 'string' };
  if (/^-?[0-9]+$/.test(v.text)) {
    const value = BigInt(v.text);
    if (value >= INT64_MIN && value <= INT64_MAX) return { kind: 'int', value, type: 'int64' };
    return { kind: 'big', value, type: '*big.Int', badType: 'big.Int' };
  }
  const value = Number(v.text);
  if (!Number.isFinite(value)) return { kind: 'string', value: v.text, type: 'string' };
  return { kind: 'float', value, type: 'float64' };
}

const plainState = () => ({
  plus: false, minus: false, sharp: false, space: false, zero: false,
  wid: 0, widPresent: false, prec: 0, precPresent: false,
});

function formatStringArg(arg, verb, state) {
  if (verb === 's' || verb === 'v') return formatString(arg.value, verb, state);
  if (verb === 'q') return quoteString(arg.value, state);
  if (verb === 'x' || verb === 'X') return formatStringHex(arg.value, verb, state);
  return null;
}

function formatFloatArg(arg, verb, state) {
  const body = floatBody(arg.value, verb, state);
  if (body === null) return null;
  const negative = partsOf(arg.value).sign < 0;
  const sign = negative ? '-' : (verb !== 'v' || state.badPlus) && state.plus ? '+' : state.space ? ' ' : '';
  return padSigned(sign, '', body, state, true);
}

function formatIntArg(arg, verb, state) {
  if ('bdoOxXv'.includes(verb)) return formatInt(arg.value, verb, state, arg.kind === 'big');
  if (arg.kind === 'big' && verb === 's') return pad(arg.value.toString(), state);
  if (arg.kind !== 'int') return null;
  if (verb === 'c') return pad(runeChar(Number(arg.value)), state);
  if (verb === 'q') return pad(quoteRune(Number(arg.value), state.plus), state);
  if (verb === 'U') return formatUnicode(arg.value, state);
  return null;
}

/** The verb's form of an argument under `state`, or null when the verb does not apply to its kind. */
function formatArg(arg, verb, state) {
  if (verb === 'T') return pad(state.precPresent ? arg.type.slice(0, state.prec) : arg.type, state);
  if (arg.kind === 'string') return formatStringArg(arg, verb, state);
  if (arg.kind === 'float') return formatFloatArg(arg, verb, state);
  return formatIntArg(arg, verb, state);
}

/** Go's bad-verb spelling: %!verb(type=value), the value in its %v form under the directive. */
function badVerb(arg, verb, state) {
  const value = arg.kind === 'int' || arg.kind === 'big'
    ? formatInt(arg.value, 'd', { ...state, sharp: false }, true)
    : arg.kind === 'float'
      ? formatFloatArg(arg, 'g', { ...state, badPlus: true, badSharp: state.sharp && !state.precPresent })
      : formatArg(arg, 'v', { ...state, sharp: false, badPlus: true });
  return `%!${verb}(${arg.badType ?? arg.type}=${value})`;
}

const extraText = (args, from) =>
  `%!(EXTRA ${args.slice(from).map((a) => `${a.type}=${formatArg(a, 'v', plainState())}`).join(', ')})`;

/**
 * An explicit [n] at format[i]: {present, valid, num, next}. A malformed one (no digits, a
 * non-digit, no closing bracket) is present but not valid, and consumes through its bracket
 * when it has one, else just the '['.
 */
function parseIndex(format, i) {
  if (format[i] !== '[') return { present: false, valid: false, num: 0, next: i };
  const close = format.indexOf(']', i + 1);
  if (close < 0) return { present: true, valid: false, num: 0, next: i + 1 };
  const inner = format.slice(i + 1, close);
  if (!/^[0-9]+$/.test(inner) || BigInt(inner) === 0n || BigInt(inner) > 1000000000n) {
    return { present: true, valid: false, num: 0, next: close + 1 };
  }
  return { present: true, valid: true, num: Number(inner), next: close + 1 };
}

/** A decimal width or precision at format[i]: {value, present, next}; absurd sizes overflow as Go's do. */
function parseNum(format, i) {
  let j = i;
  while (j < format.length && format[j] >= '0' && format[j] <= '9') j++;
  if (j === i) return { value: 0, present: false, next: i, overflow: false };
  const value = Number(format.slice(i, j));
  return { value, present: true, next: j, overflow: value > 2147483647 };
}

function parseFlags(format, i, state) {
  let j = i;
  for (;;) {
    const c = format[j];
    if (c === '#') state.sharp = true;
    else if (c === '0') state.zero = !state.minus;
    else if (c === '+') state.plus = true;
    else if (c === '-') { state.minus = true; state.zero = false; }
    else if (c === ' ') state.space = true;
    else return j;
    j++;
  }
}

/**
 * A * width or precision argument: an int64 in range (width may be negative, precision may
 * not), else Go's BADWIDTH/BADPREC with the argument still consumed. An indexed argument
 * out of range is a bad index instead, and consumes nothing.
 */
function takeStar(ctx, error, precision, indexed) {
  if (ctx.argNum >= ctx.args.length) {
    if (indexed) { ctx.badIndex = true; ctx.argNum = ctx.startArg + 1; return null; }
    ctx.prefix += `%!(${error})`;
    ctx.argNum++;
    return null;
  }
  const arg = ctx.args[ctx.argNum];
  ctx.argNum++;
  const bad = arg.kind !== 'int' || arg.value > 1000000n || arg.value < -1000000n ||
    (precision && arg.value < 0n);
  if (bad) { ctx.prefix += `%!(${error})`; return null; }
  return Number(arg.value);
}

function takeWidth(ctx, i) {
  const { format, state } = ctx;
  if (format[i] === '*') {
    ctx.firstPending = false;
    ctx.indexedVerb = false;
    ctx.verbIndexAllowed = true;
    ctx.resetArg = false;
    const value = takeStar(ctx, 'BADWIDTH', false, ctx.first.present);
    if (value !== null) {
      state.widPresent = true;
      state.wid = Math.abs(value);
      if (value < 0) { state.minus = true; state.zero = false; }
    }
    return i + 1;
  }
  const num = parseNum(format, i);
  if (num.overflow) ctx.overflow = true;
  if (num.present) {
    state.wid = num.value;
    state.widPresent = true;
    if (ctx.firstPending) ctx.badIndex = true;
  }
  return num.next;
}

function takePrecision(ctx, i) {
  const { format, state } = ctx;
  if (format[i] !== '.' || i + 1 >= format.length) return i;
  if (format[i + 1] === '.') { state.prec = 0; state.precPresent = true; return i + 1; }
  i++;
  if (ctx.firstPending) ctx.badIndex = true;
  const idx = parseIndex(format, i);
  if (idx.present) {
    ctx.reordered = true;
    ctx.precIndex = true;
    i = idx.next;
    if (idx.valid) { ctx.argNum = idx.num - 1; ctx.indexedVerb = true; ctx.resetArg = idx.num > ctx.args.length; }
    else ctx.badIndex = true;
  }
  if (format[i] === '*') {
    ctx.verbIndexAllowed = true;
    ctx.precStarred = true;
    const value = takeStar(ctx, 'BADPREC', true, idx.present || ctx.firstPending);
    ctx.indexedVerb = false;
    ctx.resetArg = false;
    if (value !== null) { state.prec = value; state.precPresent = true; }
    return i + 1;
  }
  const num = parseNum(format, i);
  if (num.overflow) ctx.overflow = true;
  state.prec = num.present ? num.value : 0;
  state.precPresent = true;
  return num.next;
}

function takeVerbIndex(ctx, i) {
  if (!ctx.verbIndexAllowed || (ctx.precIndex && !ctx.precStarred)) return i;
  const idx = parseIndex(ctx.format, i);
  if (!idx.present) return i;
  ctx.reordered = true;
  if (idx.valid) {
    ctx.argNum = idx.num - 1;
    ctx.indexedVerb = true;
    ctx.resetArg = idx.num > ctx.args.length;
  } else ctx.badIndex = true;
  return idx.next;
}

/** One directive from just after its '%': appends its text to ctx.out, returns the next index. */
function directive(ctx, i) {
  ctx.state = plainState();
  ctx.startArg = ctx.argNum;
  ctx.badIndex = false;
  ctx.prefix = '';
  ctx.precIndex = false;
  ctx.precStarred = false;
  ctx.overflow = false;
  i = parseFlags(ctx.format, i, ctx.state);
  ctx.first = parseIndex(ctx.format, i);
  ctx.firstPending = false;
  if (ctx.first.present) {
    ctx.reordered = true;
    i = ctx.first.next;
    if (ctx.first.valid) { ctx.argNum = ctx.first.num - 1; ctx.firstPending = true; }
    else ctx.badIndex = true;
  }
  ctx.indexedVerb = ctx.firstPending;
  ctx.verbIndexAllowed = !ctx.firstPending;
  ctx.resetArg = ctx.firstPending && ctx.argNum >= ctx.args.length;
  i = takeWidth(ctx, i);
  if (!ctx.overflow) i = takePrecision(ctx, i);
  if (!ctx.overflow) i = takeVerbIndex(ctx, i);
  if (ctx.overflow || i >= ctx.format.length) {
    if (!ctx.overflow && ctx.badIndex && ctx.format.endsWith('[]')) {
      ctx.out += `${ctx.prefix}%!](BADINDEX)`;
    } else ctx.noVerb = true;
    return ctx.format.length;
  }
  const verb = String.fromCodePoint(ctx.format.codePointAt(i));
  i += verb.length;
  if (verb === '%') { ctx.out += `${ctx.prefix}%`; return i; }
  if (ctx.badIndex || (ctx.indexedVerb && ctx.argNum >= ctx.args.length)) {
    ctx.out += `${ctx.prefix}%!${verb}(BADINDEX)`;
    if (ctx.resetArg) ctx.argNum = ctx.startArg;
    return i;
  }
  if (ctx.argNum >= ctx.args.length) { ctx.out += `${ctx.prefix}%!${verb}(MISSING)`; return i; }
  const arg = ctx.args[ctx.argNum];
  ctx.argNum++;
  const formatted = formatArg(arg, verb, ctx.state);
  ctx.out += ctx.prefix + (formatted === null ? badVerb(arg, verb, ctx.state) : formatted);
  return i;
}

/** sprintf(format, args): Go's fmt.Sprintf of the converted arguments. */
function sprintf([formatValue, argsValue]) {
  const format = operandOf('sprintf', 1, formatValue, 'string');
  const list = operandOf('sprintf', 2, argsValue, 'array');
  const ctx = { format, args: list.map(convert), argNum: 0, reordered: false, out: '', noVerb: false };
  let i = 0;
  while (i < format.length) {
    if (format[i] !== '%') { ctx.out += format[i]; i++; continue; }
    i = directive(ctx, i + 1);
  }
  let result = ctx.out + (ctx.noVerb ? '%!(NOVERB)' : '');
  if (!ctx.reordered && ctx.argNum < ctx.args.length) result += extraText(ctx.args, ctx.argNum);
  return result;
}

defineBuiltin('sprintf', { fn: sprintf });
