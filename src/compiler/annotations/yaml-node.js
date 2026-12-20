// L095-annotations: the YAML subset of METADATA blocks, as OPA v1.23.0 reads it (gopkg.in/yaml.v3 into
// ast.rawAnnotation): block/flow mappings and sequences, plain/single/double-quoted scalars, literal and folded
// block scalars, anchors, aliases, merge keys, tags, duplicate-key refusal, and yaml.v3 scalar resolution
// (only true/false are booleans; 010 is octal; a timestamp resolves to its RFC3339 text). A node keeps its raw
// scalar text and line so field validation can coerce the way yaml.v3 unmarshalling into a typed field does.

const NULLS = new Set(['', '~', 'null', 'Null', 'NULL']);
const BOOLS = { true: true, True: true, TRUE: true, false: false, False: false, FALSE: false };
const FLOAT_RE = /^[+-]?(\.[0-9]+|[0-9][0-9_]*(\.[0-9_]*)?)([eE][+-]?[0-9]+)?$/;
const TIME_RE = /^\d{4}-\d{2}-\d{2}([Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}(:\d{2})?)?)?$/;

export function fail(line, message) {
  const err = new Error(`yaml: line ${line}: ${message}`);
  err.yamlLine = line;
  throw err;
}

/** The resolved value of a plain scalar: null, boolean, number (int64-wrapped, else float), timestamp text, string. */
export function resolvePlain(raw) {
  if (NULLS.has(raw)) return null;
  if (Object.hasOwn(BOOLS, raw)) return BOOLS[raw];
  const int = parseYamlInt(raw);
  if (int !== undefined) return int;
  if (/^[+-]?(\.inf|\.Inf|\.INF)$/.test(raw)) return raw.startsWith('-') ? -Infinity : Infinity;
  if (/^\.(nan|NaN|NAN)$/.test(raw)) return NaN;
  if (FLOAT_RE.test(raw) && /[.eE]/.test(raw)) return Number(raw.replaceAll('_', ''));
  if (TIME_RE.test(raw)) return timestampText(raw);
  return raw;
}

function parseYamlInt(raw) {
  const s = raw.replaceAll('_', '');
  let m = /^([+-]?)(0x[0-9a-fA-F]+|0o[0-7]+|0b[01]+)$/.exec(s);
  if (m) return wrapInt(BigInt(m[2].toLowerCase()) * (m[1] === '-' ? -1n : 1n));
  m = /^([+-]?)0([0-7]+)$/.exec(s);
  if (m) return wrapInt(BigInt(`0o${m[2]}`) * (m[1] === '-' ? -1n : 1n));
  if (/^[+-]?[0-9]+$/.test(s)) return wrapInt(BigInt(s));
  return undefined;
}

/** yaml.v3 resolves an integer into int64 (wrapping past it into the uint64 range), wider into float64. */
function wrapInt(v) {
  if (v < -(2n ** 63n) || v > 2n ** 64n - 1n) return Number(v);
  return Number(BigInt.asIntN(64, v));
}

function timestampText(raw) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[Tt ](\d{2}:\d{2}:\d{2})(\.\d+)?([Zz]|[+-]\d{2}(?::\d{2})?)?)?$/.exec(raw);
  if (!m) return raw;
  const frac = m[3] ? m[3].replace(/0+$/, '').replace(/\.$/, '') : '';
  let zone = m[4] ?? 'Z';
  if (zone === 'z') zone = 'Z';
  if (/^[+-]\d{2}$/.test(zone)) zone = `${zone}:00`;
  return `${m[1]}T${m[2] ?? '00:00:00'}${frac}${zone}`;
}

export const scalar = (raw, v, style, line) => ({ k: 'scalar', raw, v, style, line });

export function stripComment(text) {
  const at = text.indexOf(' #');
  return (at === -1 ? text : text.slice(0, at)).trimEnd();
}

/**
 * Walk `text` tracking flow depth and the open quote (a quote closes on the same mark not preceded by a
 * backslash; brackets inside quotes do not count). `visit(ch, i, depth)` runs for every unquoted,
 * non-bracket character; a non-undefined return stops the walk and is the result. Otherwise the result
 * is the final `{ depth, quote }`.
 */
export function scanFlow(text, visit) {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== '\\') quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '[' || ch === '{') depth += 1;
    else if (ch === ']' || ch === '}') depth -= 1;
    else if (visit) {
      const hit = visit(ch, i, depth);
      if (hit !== undefined) return hit;
    }
  }
  return { depth, quote };
}

/** The index of the `:` ending a mapping key in `text`, or -1: a colon at flow depth 0 followed by space or end. */
export function keyColon(text) {
  const hit = scanFlow(text, (ch, i, depth) => {
    if (depth !== 0) return undefined;
    if (ch === ':' && (i + 1 === text.length || text[i + 1] === ' ')) return i;
    if (ch === '#' && i > 0 && text[i - 1] === ' ') return -1;
    return undefined;
  });
  return typeof hit === 'number' ? hit : -1;
}

function keyId(key) {
  if (key.k !== 'scalar') return `${key.k}:${JSON.stringify(plainValue(key))}`;
  return `${typeof key.v}:${String(key.v)}`;
}

export function addEntry(entries, seen, [key, value]) {
  if (key.k === 'scalar' && key.raw === '<<') {
    const sources = value.k === 'seq' ? value.items : [value];
    for (const src of sources) {
      if (src.k !== 'map') continue;
      for (const e of src.entries) {
        if (!entries.some(([k]) => keyId(k) === keyId(e[0]))) entries.push(e);
      }
    }
    return;
  }
  const id = keyId(key);
  if (seen.has(id)) {
    const err = new Error(
      `yaml: unmarshal errors:\n  line ${key.line}: mapping key "${key.raw ?? ''}" already defined at line ${seen.get(id)}`,
    );
    err.yamlLine = key.line;
    throw err;
  }
  seen.set(id, key.line);
  entries.push([key, value]);
}

/** The plain JS value of a node: scalars resolved, sequences arrays, mappings Maps keyed by resolved key value. */
export function plainValue(node) {
  if (node.k === 'scalar') return node.v;
  if (node.k === 'seq') return node.items.map(plainValue);
  const map = new Map();
  for (const [k, v] of node.entries) map.set(plainValue(k), plainValue(v));
  return map;
}

export function stripAnchorTag(text) {
  let rest = text.trimStart();
  let anchor = null;
  let tag = null;
  for (let i = 0; i < 2; i += 1) {
    const m = /^(&[^\s[\]{},]+|![^\s[\]{},]*)(?:\s+|$)/.exec(rest);
    if (!m) break;
    if (m[1].startsWith('&')) anchor = m[1].slice(1);
    else tag = m[1];
    rest = rest.slice(m[0].length);
  }
  return { anchor, tag, rest };
}

