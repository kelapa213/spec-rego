// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta.
// Its row is in DESIGN.md "Leaves". Probed against opa v1.23.0 (11 Dec 2026):
//
// - glob.match(pattern, delimiters, match): operands checked in order 1, 2, 3.
//   Pattern and match must be strings. Delimiters must be null (no delimiter) or
//   an array of one-rune strings; an empty array means the default ['.']. A wrong
//   type is eval_type_error in OPA's words: operand 2 "must be one of {array,
//   null}", a non-string element "must be array of strings but got array
//   containing <type>", a string that is not exactly one code point "must be
//   array of runes but got array containing string" (elements checked in order,
//   type and rune length interleaved). Only then is the pattern compiled, so a
//   bad pattern never masks a bad operand.
// - Pattern language (gobwas/glob, whole-string match, code points throughout):
//   '*' any run of non-delimiter characters, '**' any run at all (a run of
//   stars pairs up: '***' is '**' then '*'), '?' one non-delimiter character,
//   '{a,b,...}' alternates (nestable, alternatives may be empty; ',' and '}'
//   outside an alternate are literals), '\x' the literal x for any x, and a
//   character class. A class is either a range '[lo-hi]' / '[!lo-hi]' as the
//   whole class -- lo and hi are the raw first and third characters, escapes
//   are not read there, so '[\-a]' is the range '\' to 'a' and '[a-cx]' is an
//   error -- or a list '[abc]' / '[!abc]' of literal characters with '\x'
//   escapes, where '-' is an ordinary character ('[xa-c]' is {x, a, -, c}).
//   A class matches exactly one character, a delimiter included. Every other
//   character is a literal, delimiters included.
// - A bad pattern is eval_builtin_error "glob.match: glob: syntax error at
//   <byte offset>: <message>", the offset counting UTF-8 bytes: "trailing
//   backslash" and "unclosed `{`" and "unexpected end of input" (an unclosed
//   class, a class escape at the end, a range missing its close) at the end of
//   the pattern; "could not parse range" just past a ']' that opens an empty
//   list ('[]', '[!]'; but '[]-a]' is the range ']' to 'a'); "expected close
//   range character" just past the character after a range's hi; "range hi
//   character is less than lo" just past the range's ']' (the close is checked
//   first, so '[c-ax]' reports the close, '[z-a' the end of input).
// - glob.quote_meta(s): s with each of * ? [ \ ] { } escaped by a backslash and
//   every other character (',', '!', '-', '.' included) left alone.
//
// Matching compiles the pattern to a Thompson NFA (alternates share one entry
// state) and simulates the whole state set per code point, so it is linear in
// the text for a fixed pattern: no backtracking, however the stars and
// alternates nest.

import { builtinError, operandElementError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

/** The code points of `text`; a lone surrogate reads as U+FFFD, as Go holds it. */
function codePoints(text) {
  return [...text].map((ch) => {
    const cp = ch.codePointAt(0);
    return cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp;
  });
}

/** The UTF-8 byte offset of each code point index of `cps`, and of the end. */
function byteOffsets(cps) {
  const at = [0];
  for (const cp of cps) at.push(at[at.length - 1] + (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4));
  return at;
}

/** A pattern syntax error at code point index `index` of the parser's pattern. */
function syntax(p, index, message) {
  throw builtinError('glob.match', `glob: syntax error at ${p.bytes[index]}: ${message}`);
}

/** A fresh NFA state of parser `p`, answering its id. */
function newState(p) {
  p.eps.push([]);
  p.pred.push(null);
  p.to.push(-1);
  return p.eps.length - 1;
}

/** An atom matching one code point by `pred`, appended at the parser's tail. */
function atom(p, pred) {
  const from = newState(p);
  const to = newState(p);
  p.eps[p.cur].push(from);
  p.pred[from] = pred;
  p.to[from] = to;
  p.cur = to;
}

/** A star over `pred` (any run, empty included), appended at the tail. */
function star(p, pred) {
  const loop = newState(p);
  const to = newState(p);
  p.eps[p.cur].push(loop);
  p.eps[loop].push(to);
  p.pred[loop] = pred;
  p.to[loop] = loop;
  p.cur = to;
}

/**
 * The predicate of the class at the parser's '[' (consumed through its ']'):
 * a range when the second character is '-', else a list (see the header).
 */
function classPred(p) {
  p.i += 1;
  const neg = p.cps[p.i] === 0x21; // '!'
  if (neg) p.i += 1;
  if (p.i >= p.cps.length) syntax(p, p.cps.length, 'unexpected end of input');
  if (p.cps[p.i + 1] === 0x2d) return rangePred(p, neg); // '-'
  if (p.cps[p.i] === 0x5d) syntax(p, p.i + 1, 'could not parse range'); // ']'
  const set = new Set();
  for (;;) {
    if (p.i >= p.cps.length) syntax(p, p.cps.length, 'unexpected end of input');
    const cp = p.cps[p.i];
    if (cp === 0x5d) break;
    if (cp === 0x5c) { // '\'
      if (p.i + 1 >= p.cps.length) syntax(p, p.cps.length, 'unexpected end of input');
      set.add(p.cps[p.i + 1]);
      p.i += 2;
    } else {
      set.add(cp);
      p.i += 1;
    }
  }
  p.i += 1;
  return { kind: 'set', neg, set };
}

/** The range predicate '[lo-hi]' with the parser at lo (see the header). */
function rangePred(p, neg) {
  const lo = p.cps[p.i];
  if (p.i + 2 >= p.cps.length) syntax(p, p.cps.length, 'unexpected end of input');
  const hi = p.cps[p.i + 2];
  p.i += 3;
  if (p.i >= p.cps.length) syntax(p, p.cps.length, 'unexpected end of input');
  if (p.cps[p.i] !== 0x5d) syntax(p, p.i + 1, 'expected close range character');
  p.i += 1;
  if (hi < lo) syntax(p, p.i, 'range hi character is less than lo');
  return { kind: 'range', neg, lo, hi };
}

/** One pattern term at the parser's index (never ',', '}' of an alternate). */
function term(p) {
  const cp = p.cps[p.i];
  if (cp === 0x7b) { // '{'
    const entry = newState(p);
    const exit = newState(p);
    p.eps[p.cur].push(entry);
    p.stack.push({ entry, exit });
    p.cur = entry;
    p.i += 1;
  } else if (cp === 0x2a) { // '*', paired into '**' when it can be
    const sup = p.cps[p.i + 1] === 0x2a;
    star(p, { kind: sup ? 'any' : 'delim' });
    p.i += sup ? 2 : 1;
  } else if (cp === 0x3f) { // '?'
    atom(p, { kind: 'delim' });
    p.i += 1;
  } else if (cp === 0x5b) { // '['
    atom(p, classPred(p));
  } else if (cp === 0x5c) { // '\'
    if (p.i + 1 >= p.cps.length) syntax(p, p.cps.length, 'trailing backslash');
    atom(p, { kind: 'lit', cp: p.cps[p.i + 1] });
    p.i += 2;
  } else {
    atom(p, { kind: 'lit', cp });
    p.i += 1;
  }
}

/** The NFA of `pattern`: {eps, pred, to, start, accept}. */
function compile(pattern) {
  const cps = codePoints(pattern);
  const p = { cps, bytes: byteOffsets(cps), i: 0, eps: [], pred: [], to: [], cur: 0, stack: [] };
  const start = newState(p);
  p.cur = start;
  while (p.i < cps.length) {
    const cp = cps[p.i];
    const frame = p.stack[p.stack.length - 1];
    if (frame !== undefined && cp === 0x2c) { // ',' ends one alternative
      p.eps[p.cur].push(frame.exit);
      p.cur = frame.entry;
      p.i += 1;
    } else if (frame !== undefined && cp === 0x7d) { // '}' ends the alternate
      p.eps[p.cur].push(frame.exit);
      p.cur = frame.exit;
      p.stack.pop();
      p.i += 1;
    } else {
      term(p);
    }
  }
  if (p.stack.length > 0) syntax(p, cps.length, 'unclosed `{`');
  return { eps: p.eps, pred: p.pred, to: p.to, start, accept: p.cur };
}

/** Whether predicate `pred` takes code point `cp` under delimiters `delims`. */
function takes(pred, cp, delims) {
  if (pred.kind === 'any') return true;
  if (pred.kind === 'delim') return !delims.has(cp);
  if (pred.kind === 'lit') return cp === pred.cp;
  if (pred.kind === 'set') return pred.set.has(cp) !== pred.neg;
  return (cp >= pred.lo && cp <= pred.hi) !== pred.neg;
}

/** The epsilon closure of `seeds` in `nfa`, as a Set of state ids. */
function closure(nfa, seeds) {
  const seen = new Set(seeds);
  const work = [...seeds];
  while (work.length > 0) {
    for (const next of nfa.eps[work.pop()]) {
      if (!seen.has(next)) {
        seen.add(next);
        work.push(next);
      }
    }
  }
  return seen;
}

/** Whether `nfa` matches the whole of `text` under delimiters `delims`. */
function matches(nfa, text, delims) {
  let current = closure(nfa, [nfa.start]);
  for (const cp of codePoints(text)) {
    const seeds = [];
    for (const state of current) {
      const pred = nfa.pred[state];
      if (pred !== null && takes(pred, cp, delims)) seeds.push(nfa.to[state]);
    }
    if (seeds.length === 0) return false;
    current = closure(nfa, seeds);
  }
  return current.has(nfa.accept);
}

/** The delimiter code points of operand 2 (see the header for its errors). */
function delimitersOf(value) {
  if (value === null) return new Set();
  if (!isArray(value)) throw operandTypeError('glob.match', 2, value, 'array', 'null');
  if (value.length === 0) return new Set([0x2e]); // '.'
  const delims = new Set();
  for (const item of value) {
    if (!isString(item)) throw operandElementError('glob.match', 2, value, item, 'string');
    const cps = codePoints(item);
    if (cps.length !== 1) {
      throw operandError('glob.match', 2, 'must be array of runes but got array containing string');
    }
    delims.add(cps[0]);
  }
  return delims;
}

/** glob.match(pattern, delimiters, match). */
function globMatch(pattern, delimiters, match) {
  operandOf('glob.match', 1, pattern, 'string');
  const delims = delimitersOf(delimiters);
  operandOf('glob.match', 3, match, 'string');
  return matches(compile(pattern), match, delims);
}

/** glob.quote_meta(s): the meta characters of the header, backslash-escaped. */
function quoteMeta(text) {
  operandOf('glob.quote_meta', 1, text, 'string');
  const meta = new Set([0x2a, 0x3f, 0x5b, 0x5c, 0x5d, 0x7b, 0x7d]);
  let out = '';
  for (const cp of codePoints(text)) out += (meta.has(cp) ? '\\' : '') + String.fromCodePoint(cp);
  return out;
}

defineBuiltin('glob.match', { fn: ([pattern, delimiters, match]) => globMatch(pattern, delimiters, match) });
defineBuiltin('glob.quote_meta', { fn: ([text]) => quoteMeta(text) });
