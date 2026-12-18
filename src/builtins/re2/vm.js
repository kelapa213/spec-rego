// L073-re2 Pike VM: the AST of parse.js compiled to a Thompson program and run with
// priority-ordered threads, so matching is Go's leftmost-first (Perl-like) semantics in
// linear time, captures included, with no backtracking blow-up ((a+)+$ on a long run of
// a's is as fast as any other input). Counted repeats expand to copies, as Go expands
// them, which the parser's repeat-product cap keeps bounded.

import { foldKey } from './classes.js';

// Compile a node, appending instructions; split/jump targets are patched as they are known.
// Instructions: {op:'char', test} {op:'split', x, y} (x first) {op:'jmp', x}
// {op:'save', slot} {op:'assert', assert} {op:'match'}.
function emit(prog, node) {
  switch (node.kind) {
    case 'empty':
      return;
    case 'literal': {
      const key = node.fold ? foldKey(node.cp) : node.cp;
      prog.push({ op: 'char', test: node.fold ? (cp) => foldKey(cp) === key : (cp) => cp === key });
      return;
    }
    case 'class':
      prog.push({ op: 'char', test: node.test });
      return;
    case 'any':
      prog.push({ op: 'char', test: node.notNewline ? (cp) => cp !== 0x0a : () => true });
      return;
    case 'assert':
      prog.push({ op: 'assert', assert: node.assert });
      return;
    case 'concat':
      for (const item of node.items) emit(prog, item);
      return;
    case 'capture':
      prog.push({ op: 'save', slot: node.index * 2 });
      emit(prog, node.node);
      prog.push({ op: 'save', slot: node.index * 2 + 1 });
      return;
    case 'alt':
      emitAlt(prog, node.items);
      return;
    case 'repeat':
      emitRepeat(prog, node);
      return;
    default:
      throw new Error(`re2: no node kind ${node.kind}`);
  }
}

function emitAlt(prog, items) {
  const jumps = [];
  items.forEach((item, index) => {
    if (index === items.length - 1) {
      emit(prog, item);
      return;
    }
    const split = { op: 'split', x: prog.length + 1, y: 0 };
    prog.push(split);
    emit(prog, item);
    const jump = { op: 'jmp', x: 0 };
    prog.push(jump);
    jumps.push(jump);
    split.y = prog.length;
  });
  for (const jump of jumps) jump.x = prog.length;
}

// min copies outright, then the rest optional (nested, so an earlier copy is taken before
// a later one) or, unbounded, a loop. Greedy prefers taking a copy, lazy prefers skipping.
function emitRepeat(prog, node) {
  for (let n = 0; n < node.min; n += 1) emit(prog, node.node);
  if (node.max === -1) {
    emitLoop(prog, node);
    return;
  }
  const splits = [];
  for (let n = node.min; n < node.max; n += 1) {
    const split = { op: 'split', x: 0, y: 0 };
    prog.push(split);
    splits.push(split);
    if (node.greedy) split.x = prog.length;
    else split.y = prog.length;
    emit(prog, node.node);
  }
  for (const split of splits) {
    if (node.greedy) split.y = prog.length;
    else split.x = prog.length;
  }
}

let loopCount = 0;

function emitLoop(prog, node) {
  const at = prog.length;
  const loop = { op: 'loop', body: at + 1, exit: 0, greedy: node.greedy, id: loopCount };
  loopCount += 1;
  prog.push(loop);
  emit(prog, node.node);
  prog.push({ op: 'jmp', x: at });
  loop.exit = prog.length;
}

// The text as runes with their string spans; a lone surrogate is U+FFFD, as Go reads it.
function runesOf(text) {
  const runes = [];
  let at = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    runes.push({ cp: cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp, start: at, end: at + ch.length });
    at += ch.length;
  }
  return runes;
}

const isWord = (cp) => (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || cp === 0x5f || (cp >= 0x61 && cp <= 0x7a);

// An assertion at rune position `at` of `runes` (the whole text, wherever the search began).
function assertHolds(assert, runes, at) {
  const before = at > 0 ? runes[at - 1].cp : -1;
  const after = at < runes.length ? runes[at].cp : -1;
  switch (assert) {
    case 'beginText': return at === 0;
    case 'endText': return at === runes.length;
    case 'beginLine': return at === 0 || before === 0x0a;
    case 'endLine': return at === runes.length || after === 0x0a;
    case 'wordBoundary': return isWord(before) !== isWord(after);
    case 'notWordBoundary': return isWord(before) === isWord(after);
    default: return false;
  }
}

/**
 * Compile a parsed pattern ({node, captures, names}) to {exec(text, from), captures, names}.
 * exec searches from string index `from` (default 0) and answers null, or the leftmost-first
 * match as {index, end, groups, names}: index/end string indices of the whole match, groups
 * [whole, group 1, ...] as strings or null where a group did not take part, names the group
 * names aligned with groups (null where unnamed). Assertions see the whole text.
 */
export function compileProgram(parsed) {
  const prog = [{ op: 'save', slot: 0 }];
  emit(prog, parsed.node);
  prog.push({ op: 'save', slot: 1 }, { op: 'match' });
  const slots = (parsed.captures + 1) * 2;
  return {
    captures: parsed.captures,
    names: parsed.names,
    exec: (text, from = 0) => exec(prog, slots, parsed, text, from),
  };
}

function exec(prog, slots, parsed, text, from) {
  const runes = runesOf(text);
  let startAt = runes.findIndex((rune) => rune.end > from);
  if (startAt === -1) startAt = runes.length;
  let threads = [];
  let matched = null;
  for (let at = startAt; at <= runes.length; at += 1) {
    if (matched === null) {
      const fresh = { pc: 0, caps: new Array(slots).fill(-1), guards: {} };
      addThread(prog, threads, fresh, runes, at, new Set(threads.map((thread) => thread.pc)));
    }
    const next = [];
    const seen = new Set();
    for (const thread of threads) {
      const inst = prog[thread.pc];
      if (inst.op === 'match') {
        matched = thread.caps;
        break;
      }
      if (at < runes.length && inst.test(runes[at].cp)) {
        addThread(prog, next, { ...thread, pc: thread.pc + 1 }, runes, at + 1, seen);
      }
    }
    threads = next;
    if (threads.length === 0 && matched !== null) break;
  }
  if (matched === null) return null;
  const groups = [];
  for (let index = 0; index <= parsed.captures; index += 1) {
    const [lo, hi] = [matched[index * 2], matched[index * 2 + 1]];
    groups.push(lo === -1 || hi === -1 ? null : text.slice(offsetOf(runes, lo, text), offsetOf(runes, hi, text)));
  }
  return { index: offsetOf(runes, matched[0], text), end: offsetOf(runes, matched[1], text), groups, names: parsed.names };
}

function offsetOf(runes, at, text) {
  return at < runes.length ? runes[at].start : text.length;
}

// Epsilon closure: follow splits, jumps, saves, assertions and loops in priority order,
// adding a thread at each char or match instruction, one thread per instruction (the
// highest-priority arrival wins, as in a Pike VM). A loop entered at this position and
// reached again at the same position matched empty: it exits at once, in priority order,
// which is Go's empty-iteration semantics ((a*?)* on "aa" matches "", (a*)* on "b"
// captures ""), and ends every epsilon cycle.
function addThread(prog, threads, start, runes, at, seen) {
  const stack = [start];
  while (stack.length > 0) {
    const thread = stack.pop();
    const inst = prog[thread.pc];
    if (inst.op === 'loop') {
      if (thread.guards[inst.id] === at) {
        stack.push({ ...thread, pc: inst.exit });
      } else {
        const entered = { ...thread, pc: inst.body, guards: { ...thread.guards, [inst.id]: at } };
        const exited = { ...thread, pc: inst.exit };
        if (inst.greedy) stack.push(exited, entered);
        else stack.push(entered, exited);
      }
      continue;
    }
    if (seen.has(thread.pc)) continue;
    seen.add(thread.pc);
    if (inst.op === 'jmp') stack.push({ ...thread, pc: inst.x });
    else if (inst.op === 'split') stack.push({ ...thread, pc: inst.y }, { ...thread, pc: inst.x });
    else if (inst.op === 'save') {
      const caps = [...thread.caps];
      caps[inst.slot] = at;
      stack.push({ ...thread, pc: thread.pc + 1, caps });
    } else if (inst.op === 'assert') {
      if (assertHolds(inst.assert, runes, at)) stack.push({ ...thread, pc: thread.pc + 1 });
    } else threads.push(thread);
  }
}
