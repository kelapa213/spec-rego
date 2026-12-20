// L095-annotations: one METADATA block's fields, validated as OPA v1.23.0's parseAnnotation validates them after
// yaml.v3 unmarshals into ast.rawAnnotation: title/description/scope string fields (a scalar coerces to its text,
// a sequence or mapping is an unmarshal error), entrypoint a bool field (yaml's bool spellings), authors and
// related_resources lists of strings or maps with OPA's own refusals, organizations a list of strings, schemas a
// list of document-reference maps, custom a map. Unknown fields are ignored. Every refusal here is a
// rego_parse_error in OPA; the schema-compile refusals at the end are rego_type_error.

import { num } from '../../core/number.js';
import { objectOf } from '../../core/value.js';
import { plainValue } from './yaml.js';

function refuse(message) {
  throw new Error(message);
}

function yamlTag(node) {
  if (node.k === 'seq') return '!!seq';
  if (node.k === 'map') return '!!map';
  if (node.v === null) return '!!null';
  if (typeof node.v === 'boolean') return '!!bool';
  if (typeof node.v === 'number') return Number.isInteger(node.v) ? '!!int' : '!!float';
  return '!!str';
}

function unmarshal(node, into) {
  const shown = node.k === 'scalar' && node.raw !== '' ? ` \`${node.raw.slice(0, 7)}${node.raw.length > 7 ? '...' : ''}\`` : '';
  refuse(`yaml: unmarshal errors:\n  line ${node.line}: cannot unmarshal ${yamlTag(node)}${shown} into ${into}`);
}

/** A string field's value: a scalar's own text (null is empty), anything else an unmarshal error. */
function stringField(node) {
  if (node === undefined) return '';
  if (node.k !== 'scalar') unmarshal(node, 'string');
  if (node.v === null) return '';
  if (typeof node.v === 'string' && node.style === 'plain') return node.raw;
  return String(node.v);
}

const BOOL_WORDS = {
  y: true, Y: true, yes: true, Yes: true, YES: true, n: false, N: false, no: false, No: false, NO: false,
  true: true, True: true, TRUE: true, false: false, False: false, FALSE: false,
  on: true, On: true, ON: true, off: false, Off: false, OFF: false,
};

function boolField(node) {
  if (node === undefined) return false;
  if (node.k === 'scalar' && node.v === null) return false;
  if (node.k === 'scalar' && Object.hasOwn(BOOL_WORDS, node.raw)) return BOOL_WORDS[node.raw];
  unmarshal(node, 'bool');
  return false;
}

function listField(node, into) {
  if (node === undefined) return [];
  if (node.k === 'scalar' && node.v === null) return [];
  if (node.k !== 'seq') unmarshal(node, into);
  return node.items;
}

/** Go's %s of a YAML value, for OPA's `invalid author definition %s: ...` messages. */
function goText(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Map) {
    const parts = [...value].map(([k, v]) => `${k}:${typeof v === 'string' ? v : `%!s(${goType(v)}=${goText(v)})`}`);
    return `map[${parts.join(' ')}]`;
  }
  if (Array.isArray(value)) return `[${value.map(goText).join(' ')}]`;
  return `%!s(${goType(value)}=${String(value)})`;
}

function goType(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? 'int' : 'float64';
  if (typeof value === 'boolean') return 'bool';
  if (value === null) return '<nil>';
  return 'string';
}

function parseAuthor(item) {
  const value = plainValue(item);
  if (typeof value === 'string') {
    if (value === '') refuse('invalid author definition : author is an empty string');
    const angle = /^(.+?)\s+<([^<>\s]+)>\s*$/.exec(value.trim());
    if (angle) return { name: angle[1].trim(), email: angle[2] };
    const only = /^<([^<>\s]+)>$/.exec(value.trim());
    if (only) return { email: only[1] };
    const emptyAngle = /^(.+?)\s+<>\s*$/.exec(value.trim());
    if (emptyAngle) return { name: emptyAngle[1].trim() };
    return { name: value.trim() === value ? value : value.trim() };
  }
  if (value instanceof Map) {
    const author = {};
    if (typeof value.get('name') === 'string' && value.get('name') !== '') author.name = value.get('name');
    if (typeof value.get('email') === 'string' && value.get('email') !== '') author.email = value.get('email');
    if (author.name === undefined && author.email === undefined) {
      refuse(`invalid author definition ${goText(value)}: 'name' and/or 'email' values required in object`);
    }
    return author;
  }
  refuse(`invalid author definition ${goText(value)}: invalid value type, must be string or map`);
  return {};
}

/** The UTF-8 bytes of one code point: continuation bytes filled from the tail, then the lead byte. */
function utf8Bytes(cp) {
  if (cp < 0x80) return [cp];
  const size = cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  const bytes = new Array(size);
  let rest = cp;
  for (let i = size - 1; i > 0; i -= 1) {
    bytes[i] = 0x80 | (rest & 0x3f);
    rest >>= 6;
  }
  bytes[0] = ((0xff << (8 - size)) & 0xff) | rest;
  return bytes;
}

/** A related-resource ref as Go's url.Parse + URL.String renders it; an unparseable ref is refused. */
function urlText(ref) {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*::/.test(ref) || ref.startsWith('::')) {
    refuse(`invalid related-resource definition ${ref}: parse "${ref}": missing protocol scheme`);
  }
  if (/%(?![0-9a-fA-F]{2})/.test(ref)) {
    refuse(`invalid related-resource definition ${ref}: parse "${ref}": invalid URL escape`);
  }
  let out = '';
  for (const ch of ref) {
    if (/^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]$/.test(ch)) out += ch;
    else {
      for (const byte of utf8Bytes(ch.codePointAt(0))) out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return out.replaceAll('!', '%21');
}

function parseRelated(item) {
  const value = plainValue(item);
  if (typeof value === 'string') return { ref: urlText(value) };
  if (value instanceof Map) {
    if (typeof value.get('ref') !== 'string') {
      refuse(`invalid related-resource definition ${goText(value)}: 'ref' value required in object`);
    }
    const related = { ref: urlText(value.get('ref')) };
    if (typeof value.get('description') === 'string') related.description = value.get('description');
    return related;
  }
  refuse(`invalid related-resource definition ${goText(value)}: invalid value type, must be string or map`);
  return {};
}

const DOC_REF = /^(input|data)(\.[A-Za-z_][A-Za-z0-9_]*|\["(?:[^"\\]|\\.)*"\]|\[[0-9]+\])*$/;
const SCHEMA_REF = /^schema(\.[A-Za-z_][A-Za-z0-9_]*)+$/;

/** The path segments of a document reference: `data.foo["bar baz"][0]` is ['data', 'foo', 'bar baz', 0]. */
function docPath(ref) {
  const path = [];
  const re = /^([A-Za-z_][A-Za-z0-9_]*)|\.([A-Za-z_][A-Za-z0-9_]*)|\["((?:[^"\\]|\\.)*)"\]|\[([0-9]+)\]/g;
  let m = re.exec(ref);
  while (m !== null) {
    if (m[4] !== undefined) path.push(Number(m[4]));
    else path.push((m[1] ?? m[2] ?? m[3]).replace(/\\(.)/g, '$1'));
    m = re.exec(ref);
  }
  return path;
}

function parseSchemas(node) {
  const schemas = [];
  for (const item of listField(node, '[]map[string]interface {}')) {
    if (item.k !== 'map') unmarshal(item, 'map[string]interface {}');
    const keys = item.entries.map(([k]) => (k.k === 'scalar' ? String(k.v) : ''));
    for (const [keyNode, valueNode] of item.entries) {
      const key = keyNode.k === 'scalar' ? String(keyNode.v) : '';
      if (key === 'output' && keys.includes('input')) {
        schemas.push({ path: ['output'], ...schemaValue(key, valueNode), output: true });
        continue;
      }
      if (!DOC_REF.test(key)) refuse('invalid document reference');
      schemas.push({ path: docPath(key), ...schemaValue(key, valueNode) });
    }
  }
  return schemas;
}

function schemaValue(key, node) {
  if (node.k === 'map') return { definition: plainValue(node), definitionNode: node };
  if (node.k === 'scalar' && typeof node.v === 'string') {
    if (!SCHEMA_REF.test(node.v)) refuse('invalid schema reference');
    return { schema: node.v.split('.') };
  }
  refuse(`invalid schema declaration for path "${key}"`);
  return {};
}

/** A YAML node as a Rego value: numbers as RegoNumber, mappings as objects with string keys. */
export function regoValue(node) {
  if (node.k === 'scalar') {
    if (typeof node.v === 'number' && Number.isFinite(node.v)) return num(numberText(node.v));
    return node.v;
  }
  if (node.k === 'seq') return Object.freeze(node.items.map(regoValue));
  return objectOf(node.entries.map(([k, v]) => [keyText(k), regoValue(v)]));
}

function numberText(v) {
  if (Object.is(v, -0)) return '0';
  const text = String(v);
  return text.includes('e') && Number.isInteger(v) ? BigInt(v).toString() : text;
}

function keyText(node) {
  if (node.k !== 'scalar') return JSON.stringify(plainValue(node));
  if (node.v === null) return 'null';
  return String(node.v);
}

/**
 * The fields of one annotation block's YAML root node, OPA-validated. Throws an Error with OPA's message on the
 * first refusal (yaml unmarshal errors first, then related_resources, schemas, authors, as OPA converts them).
 * A null root is an annotation with no fields; a non-mapping root is an unmarshal error.
 */
export function annotationFields(root) {
  if (root.k === 'scalar' && root.v === null) return { scope: '', entrypoint: false };
  if (root.k !== 'map') unmarshal(root, 'ast.rawAnnotation');
  const byKey = new Map();
  for (const [k, v] of root.entries) {
    if (k.k === 'scalar' && typeof k.v === 'string') byKey.set(k.v, v);
  }
  const fields = {
    title: stringField(byKey.get('title')),
    description: stringField(byKey.get('description')),
    scope: stringField(byKey.get('scope')),
    entrypoint: boolField(byKey.get('entrypoint')),
    organizations: listField(byKey.get('organizations'), '[]string').map((item) => stringField(item)),
  };
  const custom = byKey.get('custom');
  if (custom !== undefined && !(custom.k === 'scalar' && custom.v === null)) {
    if (custom.k !== 'map') unmarshal(custom, 'map[string]interface {}');
    fields.custom = regoValue(custom);
    fields.customEmpty = custom.entries.length === 0;
  }
  fields.related_resources = listField(byKey.get('related_resources'), '[]interface {}').map(parseRelated);
  fields.schemas = parseSchemas(byKey.get('schemas'));
  fields.authors = listField(byKey.get('authors'), '[]interface {}').map(parseAuthor);
  if (byKey.has('definitions')) fields.definitions = plainValue(byKey.get('definitions'));
  return fields;
}

const SCHEMA_TYPES = ['array', 'boolean', 'integer', 'number', 'null', 'object', 'string'];

/**
 * The schema-compile refusals of an annotation's inline schema definitions, as rego_type_error messages: a `type`
 * that is no JSON-schema type, and a local `$ref` that resolves to nothing. OPA compiles schemas in its type
 * checker; this leaf reports them from the annotations stage (see the phase report for the ordering note).
 */
export function schemaCompileErrors(fields) {
  const errors = [];
  for (const schema of fields.schemas ?? []) {
    if (schema.definition instanceof Map) walkSchema(schema.definition, schema.definition, errors);
  }
  return errors;
}

function walkSchema(node, root, errors) {
  if (node instanceof Map) {
    checkSchemaType(node.get('type'), errors);
    const ref = node.get('$ref');
    if (typeof ref === 'string' && ref.startsWith('#/')) checkSchemaRef(ref, root, errors);
    for (const value of node.values()) walkSchema(value, root, errors);
  } else if (Array.isArray(node)) {
    for (const value of node) walkSchema(value, root, errors);
  }
}

function checkSchemaType(type, errors) {
  if (type === undefined) return;
  const types = Array.isArray(type) ? type : [type];
  for (const t of types) {
    if (typeof t !== 'string') {
      errors.push('unable to compile the schema: Invalid type. Expected: type, given: string/Array Of Strings');
    } else if (!SCHEMA_TYPES.includes(t)) {
      errors.push(
        `unable to compile the schema: has a primitive type that is NOT VALID -- given: /${t}/ `
        + `Expected valid values are:[${SCHEMA_TYPES.join(' ')}]`,
      );
    }
  }
}

function checkSchemaRef(ref, root, errors) {
  let at = root;
  for (const part of ref.slice(2).split('/')) {
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
    if (!(at instanceof Map) || !at.has(key)) {
      errors.push(`unable to compile the schema: Object has no key '${key}'`);
      return;
    }
    at = at.get(key);
  }
}
