// L066-json-marshal-options: Go JSON string escaping, key order and indentation.
import { defineBuiltin } from '../core/registry.js';
import { operandError, operandOf } from '../core/operands.js';
import { compareStrings, isNumber, isObject, typeName } from '../core/value.js';
import { textOf } from '../core/text.js';

const name = 'json.marshal_with_options';

function settings(opts) {
  operandOf(name, 2, opts, 'object');
  for (const [k, v] of opts) {
    if (k === 'pretty') {
      if (typeof v !== 'boolean') throw operandError(name, 2, 'key "pretty" failed cast to bool');
    } else if (k === 'prefix' || k === 'indent') {
      if (typeof v !== 'string') {
        throw operandError(name, 2, `key "${k}" failed cast to string: operand 0 must be string but got ${typeName(v)}`);
      }
    } else throw operandError(name, 2, 'object contained unknown key ' + textOf(k));
  }
  const pretty = opts.get('pretty') ?? (opts.has('indent') || opts.has('prefix'));
  return pretty ? { prefix: opts.get('prefix') ?? '', indent: opts.get('indent') ?? '\t' } : null;
}

function string(s) {
  return JSON.stringify(s).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

function entries(obj) {
  const byName = new Map();
  for (const [key, value] of obj) {
    byName.set(typeof key === 'string' ? key : write(key, null, 0), value);
  }
  return [...byName].sort(([a], [b]) => compareStrings(a, b));
}

function write(v, opts, depth) {
  if (isNumber(v)) return v.text;
  if (typeof v === 'string') return string(v);
  if (v === null || typeof v === 'boolean') return String(v);
  const object = isObject(v);
  const [open, close] = object ? '{}' : '[]';
  const child = item => write(item, opts, depth + 1);
  const items = object
    ? entries(v).map(([k, val]) => string(k) + (opts ? ': ' : ':') + child(val))
    : [...v].map(child);
  if (!opts || !items.length) return open + items.join(',') + close;
  const line = '\n' + opts.prefix + opts.indent.repeat(depth);
  const inner = line + opts.indent;
  return open + inner + items.join(',' + inner) + line + close;
}

function marshal([value, options]) {
  const opts = settings(options);
  return (opts?.prefix ?? '') + write(value, opts, 0);
}

defineBuiltin(name, { fn: marshal });
