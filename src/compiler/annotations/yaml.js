// L095-annotations: the YAML block parser of METADATA blocks (see yaml-node.js for scalar resolution and
// yaml-flow.js for flow collections and quoted scalars), as OPA v1.23.0 reads it through yaml.v3.

import { addEntry, fail, keyColon, plainValue, resolvePlain, scalar, stripAnchorTag, stripComment } from './yaml-node.js';
import { flowClosed, quotedClosed, readFlow, readQuoted, skipFlowSpace } from './yaml-flow.js';

export { plainValue };

class Yaml {
  constructor(text) {
    this.lines = text.split('\n').map((t, i) => ({ text: t.replace(/\r$/, ''), line: i + 1 }));
    this.pos = 0;
    this.anchors = new Map();
  }

  peek() {
    let i = this.pos;
    while (i < this.lines.length) {
      const t = this.lines[i].text;
      if (t.trim() === '' || t.trimStart().startsWith('#')) { i += 1; continue; }
      if (/^---($| )/.test(t.trim())) { i += 1; continue; }
      break;
    }
    return i < this.lines.length ? { ...this.lines[i], index: i } : null;
  }

  take() {
    const p = this.peek();
    if (p === null) return null;
    this.pos = p.index + 1;
    return p;
  }

  indentOf(text, line) {
    let n = 0;
    while (text[n] === ' ') n += 1;
    if (text[n] === '\t') fail(line, 'found character that cannot start any token');
    return n;
  }

  parse() {
    const p = this.peek();
    if (p === null) return scalar('', null, 'plain', 1);
    const node = this.block(this.indentOf(p.text, p.line));
    const rest = this.peek();
    if (rest !== null && !/^\.\.\.($| )/.test(rest.text.trim())) {
      fail(rest.line, 'did not find expected <document start>');
    }
    return node;
  }

  block(minIndent) {
    const p = this.peek();
    if (p === null) return scalar('', null, 'plain', this.lines.length);
    const indent = this.indentOf(p.text, p.line);
    if (indent < minIndent) return scalar('', null, 'plain', p.line);
    const content = p.text.slice(indent);
    if (content === '-' || content.startsWith('- ')) return this.sequence(indent);
    if (this.isMappingLine(content)) return this.mapping(indent);
    this.take();
    return this.inlineOrScalar(content, indent, p.line, indent);
  }

  isMappingLine(content) {
    if (content.startsWith('? ')) return true;
    const bare = stripAnchorTag(content).rest;
    return keyColon(bare) !== -1 && !bare.startsWith('[') && !bare.startsWith('{');
  }

  sequence(indent) {
    const items = [];
    let line = 0;
    for (;;) {
      const p = this.peek();
      if (p === null || this.indentOf(p.text, p.line) !== indent) break;
      const content = p.text.slice(indent);
      if (content !== '-' && !content.startsWith('- ')) break;
      this.take();
      line = line || p.line;
      const rest = content.slice(1);
      const gap = rest.length - rest.trimStart().length;
      const itemIndent = indent + 1 + Math.max(gap, 1);
      const itemText = rest.trimStart();
      if (itemText === '') items.push(this.block(indent + 1));
      else if (this.isMappingLine(itemText)) items.push(this.mapping(itemIndent, { text: itemText, line: p.line }));
      else if (itemText === '-' || itemText.startsWith('- ')) {
        this.lines.splice(this.pos, 0, { text: ' '.repeat(itemIndent) + itemText, line: p.line });
        items.push(this.sequence(itemIndent));
      } else items.push(this.inlineOrScalar(itemText, itemIndent, p.line, indent));
    }
    return { k: 'seq', items, line };
  }

  mapping(indent, first = null) {
    const entries = [];
    const seen = new Map();
    let line = first?.line ?? 0;
    let pending = first;
    for (;;) {
      let content;
      let atLine;
      if (pending !== null) { content = pending.text; atLine = pending.line; pending = null; } else {
        const p = this.peek();
        if (p === null || this.indentOf(p.text, p.line) !== indent) break;
        content = p.text.slice(indent);
        if (!this.isMappingLine(content)) break;
        this.take();
        atLine = p.line;
      }
      line = line || atLine;
      addEntry(entries, seen, this.mappingEntry(content, indent, atLine));
    }
    return { k: 'map', entries, line };
  }

  mappingEntry(content, indent, line) {
    let text = content;
    if (text.startsWith('? ')) text = text.slice(2);
    const colon = keyColon(text);
    if (colon === -1) fail(line, "could not find expected ':'");
    const key = this.flowOrScalar(text.slice(0, colon).trim(), line);
    const rest = text.slice(colon + 1).trimStart();
    if (rest !== '') return [key, this.inlineOrScalar(rest, indent, line, indent)];
    const p = this.peek();
    if (p === null) return [key, scalar('', null, 'plain', line)];
    const nextIndent = this.indentOf(p.text, p.line);
    const next = p.text.slice(nextIndent);
    if (nextIndent > indent) return [key, this.block(nextIndent)];
    if (nextIndent === indent && (next === '-' || next.startsWith('- '))) return [key, this.sequence(indent)];
    return [key, scalar('', null, 'plain', line)];
  }

  inlineOrScalar(text, indent, line, parentIndent) {
    const { anchor, tag, rest } = stripAnchorTag(text);
    let node;
    if (rest === '' && (anchor !== null || tag !== null)) node = this.block(parentIndent + 1);
    else if (rest.startsWith('|') || rest.startsWith('>')) node = this.blockScalar(rest, parentIndent, line);
    else if (rest.startsWith('*')) node = this.alias(rest, line);
    else if (rest.startsWith('[') || rest.startsWith('{')) node = this.flow(rest, line);
    else if (rest.startsWith('"') || rest.startsWith("'")) node = this.quoted(rest, line);
    else node = this.plain(rest, indent, line);
    if (tag === '!!str' && node.k === 'scalar') node = scalar(node.raw, node.raw, 'tagged', line);
    if (anchor !== null) this.anchors.set(anchor, node);
    return node;
  }

  alias(text, line) {
    const name = stripComment(text.slice(1)).trim();
    const node = this.anchors.get(name);
    if (node === undefined) fail(line, `unknown anchor '${name}' referenced`);
    return node;
  }

  plain(text, indent, line) {
    let raw = stripComment(text).trim();
    for (;;) {
      const p = this.peek();
      if (p === null) break;
      const nextIndent = this.indentOf(p.text, p.line);
      if (nextIndent <= indent) break;
      const content = p.text.slice(nextIndent);
      if (this.isMappingLine(content) || content === '-' || content.startsWith('- ')) break;
      this.take();
      raw = `${raw} ${stripComment(content).trim()}`;
    }
    if (raw.includes(': ') || raw.endsWith(':')) fail(line, 'mapping values are not allowed in this context');
    return scalar(raw, resolvePlain(raw), 'plain', line);
  }

  quoted(text, line) {
    let joined = text;
    while (!quotedClosed(joined)) {
      const p = this.take();
      if (p === null) fail(line, 'found unexpected end of stream');
      joined = `${joined}\n${p.text.trim()}`;
    }
    const { value, rest } = readQuoted(joined, line);
    if (stripComment(rest).trim() !== '') fail(line, 'did not find expected node content');
    return scalar(value, value, text[0] === '"' ? 'double' : 'single', line);
  }

  flow(text, line) {
    let joined = text;
    while (!flowClosed(joined)) {
      const p = this.take();
      if (p === null) {
        fail(line, joined.includes('[') ? "did not find expected ',' or ']'" : "did not find expected ',' or '}'");
      }
      joined = `${joined}\n${p.text.trim()}`;
    }
    const state = { text: joined, pos: 0, line, anchors: this.anchors };
    const node = readFlow(state);
    skipFlowSpace(state);
    if (state.pos < state.text.length && stripComment(state.text.slice(state.pos)).trim() !== '') {
      fail(line, 'did not find expected node content');
    }
    return node;
  }

  flowOrScalar(text, line) {
    if (text.startsWith('[') || text.startsWith('{')) {
      return readFlow({ text, pos: 0, line, anchors: this.anchors });
    }
    if (text.startsWith('"') || text.startsWith("'")) {
      const { value } = readQuoted(text, line);
      return scalar(value, value, 'quoted', line);
    }
    return scalar(text, resolvePlain(text), 'plain', line);
  }

  blockScalar(header, parentIndent, line) {
    const folded = header[0] === '>';
    const mods = stripComment(header.slice(1)).trim();
    if (!/^[+-]?[0-9]?$|^[0-9][+-]?$/.test(mods)) fail(line, 'did not find expected comment or line break');
    const digit = /[0-9]/.exec(mods);
    const collected = [];
    let blockIndent = digit ? parentIndent + Number(digit[0]) : null;
    while (this.pos < this.lines.length) {
      const { text } = this.lines[this.pos];
      if (text.trim() === '') { collected.push(''); this.pos += 1; continue; }
      const indent = this.indentOf(text, line);
      if (blockIndent === null) {
        if (indent <= parentIndent) break;
        blockIndent = indent;
      }
      if (indent < blockIndent) break;
      collected.push(text.slice(blockIndent));
      this.pos += 1;
    }
    while (collected.length > 0 && collected[0] === '') collected.shift();
    let body = folded ? foldLines(collected) : collected.join('\n');
    if (mods.includes('-')) body = body.replace(/\n+$/, '');
    else if (!mods.includes('+')) body = `${body.replace(/\n+$/, '')}\n`;
    else if (body !== '' && !body.endsWith('\n')) body = `${body}\n`;
    if (collected.length === 0) body = '';
    return scalar(body, body, 'block', line);
  }
}

function foldLines(lines) {
  let out = '';
  lines.forEach((text, i) => {
    if (i === 0) { out = text; return; }
    if (text === '' || lines[i - 1] === '' || text.startsWith(' ') || lines[i - 1].startsWith(' ')) out += `\n${text}`;
    else out += ` ${text}`;
  });
  return lines.length > 0 ? `${out}\n` : '';
}

/** Parses the YAML text of one METADATA block into a node; throws an Error whose message is yaml.v3's. */
export function parseYaml(text) {
  return new Yaml(text).parse();
}
