// L095-annotations: YAML flow collections and quoted scalars (see yaml.js for the block parser and
// yaml-node.js for scalar resolution); readFlow/readQuoted are the entry points the block parser calls.

import { addEntry, fail, resolvePlain, scalar, scanFlow, stripAnchorTag } from './yaml-node.js';

export function quotedClosed(text) {
  try {
    readQuoted(text, 1);
    return true;
  } catch {
    return false;
  }
}

export function readQuoted(text, line) {
  const quote = text[0];
  let out = '';
  let i = 1;
  while (i < text.length) {
    const ch = text[i];
    if (quote === "'" && ch === "'" && text[i + 1] === "'") { out += "'"; i += 2; continue; }
    if (ch === quote) return { value: out, rest: text.slice(i + 1) };
    if (quote === '"' && ch === '\\') {
      const read = readEscape(text, i, line);
      out += read.value;
      i = read.next;
      continue;
    }
    out += ch === '\n' ? ' ' : ch;
    i += 1;
  }
  fail(line, 'found unexpected end of stream');
  return { value: out, rest: '' };
}

const ESCAPES = {
  0: '\0', a: '\x07', b: '\b', t: '\t', n: '\n', v: '\x0b', f: '\f', r: '\r', e: '\x1b',
  ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029',
};

function readEscape(text, i, line) {
  const ch = text[i + 1];
  if (ch === '\n') return { value: '', next: i + 2 };
  if (Object.hasOwn(ESCAPES, ch)) return { value: ESCAPES[ch], next: i + 2 };
  const widths = { x: 2, u: 4, U: 8 };
  if (Object.hasOwn(widths, ch)) {
    const hex = text.slice(i + 2, i + 2 + widths[ch]);
    if (!new RegExp(`^[0-9a-fA-F]{${widths[ch]}}$`).test(hex)) fail(line, 'did not find URI escaped octet');
    return { value: String.fromCodePoint(Number.parseInt(hex, 16)), next: i + 2 + widths[ch] };
  }
  fail(line, 'found unknown escape character');
  return { value: '', next: i + 2 };
}

export function flowClosed(text) {
  const { depth, quote } = scanFlow(text);
  return depth <= 0 && quote === '';
}

export function skipFlowSpace(state) {
  while (state.pos < state.text.length && /\s/.test(state.text[state.pos])) state.pos += 1;
  if (state.text[state.pos] === '#') {
    while (state.pos < state.text.length && state.text[state.pos] !== '\n') state.pos += 1;
    skipFlowSpace(state);
  }
}

export function readFlow(state) {
  skipFlowSpace(state);
  const { anchor, tag, rest } = stripAnchorTag(state.text.slice(state.pos));
  if (anchor !== null || tag !== null) state.pos = state.text.length - rest.length;
  skipFlowSpace(state);
  const ch = state.text[state.pos];
  let node;
  if (ch === '[') node = readFlowSeq(state);
  else if (ch === '{') node = readFlowMap(state);
  else if (ch === '"' || ch === "'") {
    const read = readQuoted(state.text.slice(state.pos), state.line);
    state.pos = state.text.length - read.rest.length;
    node = scalar(read.value, read.value, 'quoted', state.line);
  } else if (ch === '*') {
    const m = /^\*[^\s,\]}]+/.exec(state.text.slice(state.pos));
    state.pos += m[0].length;
    node = state.anchors.get(m[0].slice(1));
    if (node === undefined) fail(state.line, `unknown anchor '${m[0].slice(1)}' referenced`);
  } else node = readFlowPlain(state);
  if (tag === '!!str' && node.k === 'scalar') node = scalar(node.raw, node.raw, 'tagged', state.line);
  if (anchor !== null) state.anchors.set(anchor, node);
  return node;
}

function readFlowSeq(state) {
  state.pos += 1;
  const items = [];
  for (;;) {
    skipFlowSpace(state);
    if (state.text[state.pos] === ']') { state.pos += 1; break; }
    if (state.pos >= state.text.length) fail(state.line, "did not find expected ',' or ']'");
    items.push(readFlowEntry(state));
    skipFlowSpace(state);
    if (state.text[state.pos] === ',') { state.pos += 1; continue; }
    if (state.text[state.pos] === ']') { state.pos += 1; break; }
    fail(state.line, "did not find expected ',' or ']'");
  }
  return { k: 'seq', items, line: state.line };
}

function readFlowEntry(state) {
  const node = readFlow(state);
  skipFlowSpace(state);
  if (state.text[state.pos] === ':' && /[\s,\]}]/.test(state.text[state.pos + 1] ?? ' ')) {
    state.pos += 1;
    return { k: 'map', entries: [[node, readFlowValue(state)]], line: state.line };
  }
  return node;
}

function readFlowValue(state) {
  skipFlowSpace(state);
  if (',]}'.includes(state.text[state.pos] ?? ',')) return scalar('', null, 'plain', state.line);
  return readFlow(state);
}

function readFlowMap(state) {
  state.pos += 1;
  const entries = [];
  const seen = new Map();
  for (;;) {
    skipFlowSpace(state);
    if (state.text[state.pos] === '}') { state.pos += 1; break; }
    if (state.pos >= state.text.length) fail(state.line, "did not find expected ',' or '}'");
    const key = readFlow(state);
    skipFlowSpace(state);
    let value = scalar('', null, 'plain', state.line);
    if (state.text[state.pos] === ':') {
      state.pos += 1;
      value = readFlowValue(state);
    }
    addEntry(entries, seen, [key, value]);
    skipFlowSpace(state);
    if (state.text[state.pos] === ',') { state.pos += 1; continue; }
    if (state.text[state.pos] === '}') { state.pos += 1; break; }
    fail(state.line, "did not find expected ',' or '}'");
  }
  return { k: 'map', entries, line: state.line };
}

function readFlowPlain(state) {
  const start = state.pos;
  while (state.pos < state.text.length && !',]}'.includes(state.text[state.pos])) {
    if (state.text[state.pos] === ':' && /[\s,\]}]/.test(state.text[state.pos + 1] ?? ' ')) break;
    if (state.text[state.pos] === '#' && state.text[state.pos - 1] === ' ') break;
    state.pos += 1;
  }
  const raw = state.text.slice(start, state.pos).trim();
  if (raw === '') fail(state.line, 'did not find expected node content');
  return scalar(raw, resolvePlain(raw), 'plain', state.line);
}

