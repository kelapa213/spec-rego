// L073-re2 parser: Go's regexp/syntax grammar (the Perl-flavoured syntax regexp.Compile
// accepts) into an AST the Pike VM in vm.js compiles; escapes and classes are items.js.
// Every refusal is Go's own message, `error parsing regexp: <what>: \`<the offending
// text>\``, probed against the binary: the snippet is the operator, the group opener, or
// the whole expression for an unexpected ), a missing ) and nesting past Go's depth of
// 1000. Counted repeats are capped as Go caps them: a count over 1000, or a repeat whose
// counted nesting multiplies past 1000 ((a{100}){11}), is an invalid repeat count.
// Backreferences and look-around are refused as Go refuses them.

import { CODES, regoError } from '../../core/errors.js';
import { escapeItem, parseClass } from './items.js';

const MAX_REPEAT = 1000;
const MAX_DEPTH = 1000;

// A parse refusal in Go's words; compileRegex throws it, regex.match prefixes its name.
export function parseError(what, snippet) {
  return regoError(CODES.evalBuiltin, `error parsing regexp: ${what}: \`${snippet}\``);
}

// The pattern as runes: code points, a lone surrogate read as U+FFFD, each with its span in
// the (surrogate-normalised) text so error snippets slice exactly what Go quotes.
function runesOf(pattern) {
  const text = pattern.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
  const runes = [];
  let at = 0;
  for (const ch of text) {
    runes.push({ cp: ch.codePointAt(0), start: at, end: at + ch.length });
    at += ch.length;
  }
  return { text, runes };
}

const isDigit = (cp) => cp >= 0x30 && cp <= 0x39;

class Parser {
  constructor(pattern) {
    const { text, runes } = runesOf(pattern);
    this.text = text;
    this.runes = runes;
    this.pos = 0;
    this.captures = 0;
    this.names = [null];
  }

  peek(ahead = 0) {
    const rune = this.runes[this.pos + ahead];
    return rune === undefined ? -1 : rune.cp;
  }

  slice(from, to) {
    const start = from < this.runes.length ? this.runes[from].start : this.text.length;
    const end = to > 0 && to <= this.runes.length ? this.runes[to - 1].end : start;
    return this.text.slice(start, end);
  }

  fail(what, from, to) {
    throw parseError(what, this.slice(from, to));
  }

  failTrailingBackslash() {
    throw parseError('trailing backslash at end of expression', '');
  }

  parse() {
    const flags = { i: false, m: false, s: false, U: false };
    const node = this.parseAlt(flags);
    if (this.pos < this.runes.length) throw parseError('unexpected )', this.text);
    if (height(node) > MAX_DEPTH) throw parseError('expression nests too deeply', this.text);
    return { node, captures: this.captures, names: this.names };
  }

  parseAlt(flags) {
    const branches = [this.parseConcat(flags)];
    while (this.peek() === 0x7c) {
      this.pos += 1;
      branches.push(this.parseConcat(flags));
    }
    return branches.length === 1 ? branches[0] : { kind: 'alt', items: branches };
  }

  parseConcat(flags) {
    const items = [];
    while (this.pos < this.runes.length && this.peek() !== 0x7c && this.peek() !== 0x29) {
      const atom = this.parseAtom(flags);
      if (atom !== null) items.push(this.parseRepeat(atom, flags));
    }
    if (items.length === 0) return { kind: 'empty' };
    return items.length === 1 ? items[0] : { kind: 'concat', items };
  }

  // A repetition operator after an atom, with its lazy mark; a second one is Go's nested
  // repetition refusal, quoted as both operators together, lazy marks included.
  parseRepeat(atom, flags) {
    const op = this.repeatOp();
    if (op === null) return atom;
    const [min, max, from, to] = op;
    if (min > MAX_REPEAT || max > MAX_REPEAT || repeatProduct(atom, min, max) > MAX_REPEAT) {
      this.fail('invalid repeat count', from, to);
    }
    let greedy = !flags.U;
    if (this.peek() === 0x3f) {
      greedy = !greedy;
      this.pos += 1;
    }
    const next = this.repeatOp();
    if (next !== null) this.fail('invalid nested repetition operator', from, next[3] + (this.peek() === 0x3f ? 1 : 0));
    return simplifyRepeat(atom, min, max, greedy);
  }

  // The operator at the cursor as [min, max, from, to] (max -1 unbounded), consuming it, or
  // null when the cursor is no operator: a { that is not {n}, {n,} or {n,m} is a literal.
  repeatOp() {
    const cp = this.peek();
    const from = this.pos;
    if (cp === 0x2a || cp === 0x2b || cp === 0x3f) {
      this.pos += 1;
      return cp === 0x2a ? [0, -1, from, this.pos] : cp === 0x2b ? [1, -1, from, this.pos] : [0, 1, from, this.pos];
    }
    if (cp !== 0x7b) return null;
    let at = from + 1;
    while (isDigit(this.peek(at - from))) at += 1;
    if (at === from + 1) return null;
    const min = Number(this.slice(from + 1, at));
    let max = min;
    if (this.peek(at - from) === 0x2c) {
      const digitsFrom = at + 1;
      at = digitsFrom;
      while (isDigit(this.peek(at - from))) at += 1;
      max = at === digitsFrom ? -1 : Number(this.slice(digitsFrom, at));
    }
    if (this.peek(at - from) !== 0x7d) return null;
    this.pos = at + 1;
    if (max !== -1 && min > max) this.fail('invalid repeat count', from, this.pos);
    return [min, max, from, this.pos];
  }

  parseAtom(flags) {
    const from = this.pos;
    const cp = this.peek();
    if (cp === 0x2a || cp === 0x2b || cp === 0x3f || (cp === 0x7b && this.repeatOp() !== null)) {
      if (cp !== 0x7b) this.pos += 1;
      this.fail('missing argument to repetition operator', from, this.pos + (this.peek() === 0x3f ? 1 : 0));
    }
    this.pos += 1;
    if (cp === 0x28) return this.parseGroup(flags, from);
    if (cp === 0x5b) return parseClass(this, flags, from);
    if (cp === 0x2e) return { kind: 'any', notNewline: !flags.s };
    if (cp === 0x5e) return { kind: 'assert', assert: flags.m ? 'beginLine' : 'beginText' };
    if (cp === 0x24) return { kind: 'assert', assert: flags.m ? 'endLine' : 'endText' };
    if (cp === 0x5c) return this.parseEscape(flags, from);
    return { kind: 'literal', cp, fold: flags.i };
  }

  // ( ... ): a capture, (?: ... ), (?flags) for the rest of the enclosing group (null: no
  // atom; later alternation branches see it, the enclosing group does not), (?flags: ... ),
  // or a named capture (?P<name> ... ) / (?<name> ... ).
  parseGroup(flags, from) {
    if (this.peek() !== 0x3f) return this.groupBody(flags, true, null);
    if (this.peek(1) === 0x3c || (this.peek(1) === 0x50 && this.peek(2) === 0x3c)) return this.namedGroup(flags, from);
    if (this.peek(1) === 0x3a) {
      this.pos += 2;
      return this.groupBody(flags, false, null);
    }
    let at = this.pos + 1;
    let sign = true;
    let seen = 0;
    const inner = { ...flags };
    for (;;) {
      const cp = this.peek(at - this.pos);
      if (cp === 0x69 || cp === 0x6d || cp === 0x73 || cp === 0x55) {
        inner[String.fromCodePoint(cp)] = sign;
        seen += 1;
        at += 1;
      } else if (cp === 0x2d && sign) {
        sign = false;
        seen = 0;
        at += 1;
      } else if ((cp === 0x29 || cp === 0x3a) && seen > 0) {
        this.pos = at + 1;
        if (cp === 0x29) {
          Object.assign(flags, inner);
          return null;
        }
        return this.groupBody(inner, false, null);
      } else {
        this.fail('invalid or unsupported Perl syntax', from, cp === -1 ? at : at + 1);
      }
    }
  }

  namedGroup(flags, from) {
    let at = this.pos + (this.peek(1) === 0x50 ? 3 : 2);
    const nameFrom = at;
    while (at < this.runes.length && this.runes[at].cp !== 0x3e) at += 1;
    const name = this.slice(nameFrom, at);
    if (at >= this.runes.length || !/^[A-Za-z0-9_]+$/.test(name)) {
      this.fail('invalid named capture', from, Math.min(at + 1, this.runes.length));
    }
    this.pos = at + 1;
    return this.groupBody(flags, true, name);
  }

  groupBody(flags, capture, name) {
    const inner = { ...flags };
    const index = capture ? (this.captures += 1) : 0;
    if (capture) this.names[index] = name;
    const node = this.parseAlt(inner);
    if (this.peek() !== 0x29) throw parseError('missing closing )', this.text);
    this.pos += 1;
    return capture ? { kind: 'capture', index, node } : node;
  }

  parseEscape(flags, from) {
    if (this.pos >= this.runes.length) this.failTrailingBackslash();
    const cp = this.peek();
    const assert = { 0x41: 'beginText', 0x62: 'wordBoundary', 0x42: 'notWordBoundary', 0x7a: 'endText' }[cp];
    if (assert !== undefined) {
      this.pos += 1;
      return { kind: 'assert', assert };
    }
    if (cp === 0x51) return this.quoted(flags);
    const item = escapeItem(this, from);
    if (item.set !== undefined) return { kind: 'class', test: item.set };
    return { kind: 'literal', cp: item.cp, fold: flags.i };
  }

  // \Q ... \E: every rune literal, to the \E or the end of the expression.
  quoted(flags) {
    this.pos += 1;
    const items = [];
    while (this.pos < this.runes.length) {
      if (this.peek() === 0x5c && this.peek(1) === 0x45) {
        this.pos += 2;
        break;
      }
      items.push({ kind: 'literal', cp: this.peek(), fold: flags.i });
      this.pos += 1;
    }
    if (items.length === 0) return { kind: 'empty' };
    return items.length === 1 ? items[0] : { kind: 'concat', items };
  }
}

// Go's simplify for a repeat: {0} and {1} vanish into their atom, and a star, plus or
// question of a star, plus or question (through a non-capturing group) collapses to one.
function simplifyRepeat(atom, min, max, greedy) {
  if (max === 0) return { kind: 'empty' };
  if (min === 1 && max === 1) return atom;
  if (atom.kind === 'capture' && atom.node.kind === 'repeat' && atom.node.min === 0 && atom.node.max === -1) {
    const inner = { ...atom.node, greedy: greedy && atom.node.greedy };
    return { kind: 'capture', index: atom.index, node: inner };
  }
  if (atom.kind !== 'repeat') return { kind: 'repeat', node: atom, min, max, greedy };
  const star = { kind: 'repeat', node: atom.node, min: 0, max: -1, greedy: greedy && atom.greedy };
  if (max === -1 && (atom.max === -1 || (atom.min === 0 && atom.max === 1))) {
    return min === 0 || atom.min === 0 ? star : { ...star, min: 1 };
  }
  if (min === 0 && max === 1 && atom.max === -1) return star;
  return { kind: 'repeat', node: atom, min, max, greedy };
}

// The counted-repeat product Go caps at 1000: a repeat multiplies the deepest counted
// repeat inside it by its own count (the larger of its bounds, the minimum when unbounded).
function repeatProduct(atom, min, max) {
  return (max === -1 ? min : Math.max(min, max)) * countedDepth(atom);
}

function countedDepth(node) {
  if (node.kind === 'repeat') {
    const count = node.max === -1 ? node.min : Math.max(node.min, node.max);
    return Math.max(1, count * countedDepth(node.node));
  }
  if (node.kind === 'concat' || node.kind === 'alt') return Math.max(1, ...node.items.map(countedDepth));
  if (node.kind === 'capture') return countedDepth(node.node);
  return 1;
}

// The AST height Go caps at 1000 (a capture, alternation, concatenation or repeat level).
function height(node) {
  if (node.kind === 'concat' || node.kind === 'alt') return 1 + Math.max(...node.items.map(height));
  if (node.kind === 'capture' || node.kind === 'repeat') return 1 + height(node.node);
  return 1;
}

/** Parse `pattern` as Go's regexp.Compile does: {node, captures, names}, or throw Go's error. */
export function parseRegex(pattern) {
  return new Parser(pattern).parse();
}
