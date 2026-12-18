// L096-metadata: rego.metadata.rule, rego.metadata.chain. Its row is in DESIGN.md "Leaves".
//
// Measured against OPA v1.23.0 (see LAPORAN-REGO-PHASE-6-L096.md):
//
// - Both are nullary and answer for the rule whose body/head is being evaluated: a function rule answers for
//   itself (not its caller), an `else` link answers as an unannotated rule of the same path (the head rule's
//   annotation does not carry into the link), and a call in the query itself is undefined.
// - rule() is the current rule's first rule-scope annotation as an object, or {} when it has none (a
//   document-scope annotation alone does not count). Stacked rule blocks: rule() shows the first in source
//   order, chain() shows every one as its own node, last block first. In the query both are undefined, and
//   under --strict-builtin-errors an eval_builtin_error: the function must only be called within a rule.
// - chain() is [{path, annotations?}, ...]: the rule node first (annotations only when a rule-scope block is
//   attached), then the document annotation at the rule's path, then the package annotation of the rule's
//   package, then subpackages annotations from the longest package prefix down to the first segment. A
//   package annotation of an ancestor package is not in the chain. Path segments are strings: a ground
//   scalar head segment shows as its text (`p[1]` is ["t", "p", "1"], `p[true]` ends "true"), and the path
//   stops before a non-scalar or non-ground segment.
// - An annotation object carries scope always, then title, description, authors ({name?, email?}),
//   organizations, related_resources ({ref, description?}), schemas, custom and entrypoint when present.
//   A schema entry is {path, definition} or {path, schema}; the `output` entry beside an `input` one is
//   dropped. `definitions` and unknown fields never show; an empty custom map does not show.
//
// The evaluator hands a plain builtin only its argument values and the Context, which names no current rule,
// so these register as specials: a special sees its own Call node, and the Call node's identity locates the
// rule that owns it in the compiled program (the modules' rules and their else links, walked once per
// program and cached). A call no rule owns is the query's, and is undefined, as in OPA. The one-argument
// form is the output-argument form every builtin takes, matched against the value.

import { intercept, match } from '../core/eval.js';
import { CODES, InternalError, regoError } from '../core/errors.js';
import { num, RegoNumber } from '../core/number.js';
import { defineSpecial } from '../core/registry.js';
import { arrayOf, keyOf, objectOf } from '../core/value.js';

/** A plain YAML value (a schema definition: Map, Array, string, number, boolean, null) as a Rego value. */
function plainToRego(value) {
  if (value instanceof Map) return objectOf([...value].map(([k, v]) => [String(k), plainToRego(v)]));
  if (Array.isArray(value)) return arrayOf(value.map(plainToRego));
  if (typeof value === 'number') return num(value);
  return value;
}

/** One schema entry of an annotation as a Rego value: {path, definition} or {path, schema}. */
function schemaValue(entry) {
  const path = arrayOf(entry.path.map((seg) => (typeof seg === 'number' ? num(seg) : seg)));
  if (entry.definition !== undefined) {
    return objectOf([['path', path], ['definition', plainToRego(entry.definition)]]);
  }
  return objectOf([['path', path], ['schema', arrayOf(entry.schema)]]);
}

/** An annotation (L095's object) as the Rego object rule() and chain() show. */
function annotationValue(annotation) {
  const pairs = [['scope', annotation.scope]];
  if (annotation.title !== undefined) pairs.push(['title', annotation.title]);
  if (annotation.description !== undefined) pairs.push(['description', annotation.description]);
  if (annotation.authors !== undefined) {
    pairs.push(['authors', arrayOf(annotation.authors.map((author) => {
      const fields = [];
      if (author.name !== undefined) fields.push(['name', author.name]);
      if (author.email !== undefined) fields.push(['email', author.email]);
      return objectOf(fields);
    }))]);
  }
  if (annotation.organizations !== undefined) {
    pairs.push(['organizations', arrayOf(annotation.organizations)]);
  }
  if (annotation.related_resources !== undefined) {
    pairs.push(['related_resources', arrayOf(annotation.related_resources.map((related) => {
      const fields = [['ref', related.ref]];
      if (related.description !== undefined) fields.push(['description', related.description]);
      return objectOf(fields);
    }))]);
  }
  if (annotation.schemas !== undefined) {
    const schemas = annotation.schemas.filter((entry) => entry.output !== true).map(schemaValue);
    if (schemas.length > 0) pairs.push(['schemas', arrayOf(schemas)]);
  }
  if (annotation.custom !== undefined) pairs.push(['custom', annotation.custom]);
  if (annotation.entrypoint !== undefined) pairs.push(['entrypoint', true]);
  return objectOf(pairs);
}

/** The ground value of a ref segment term (L095's reading of one), or undefined when it is not ground. */
function groundValue(term) {
  switch (term?.kind) {
    case 'Scalar': return term.value;
    case 'ArrayTerm':
    case 'SetTerm': {
      const items = [];
      for (const item of term.items) {
        const value = groundValue(item);
        if (value === undefined) return undefined;
        items.push(value);
      }
      return items;
    }
    default: return undefined;
  }
}

/** A package ref's path segments, as L095's packagePath reads them. */
function packagePath(mod) {
  // Live parser: package ref head is `data`, path holds the package segments.
  const head = mod.package.head.name ?? mod.package.head.value;
  const segments = mod.package.path.map((seg) => groundValue(seg) ?? seg.text);
  return head === 'data' ? segments : [head, ...segments];
}

/** A path segment as chain() shows it: a string as it is, any other ground scalar as its text. */
function segmentText(value) {
  if (typeof value === 'string') return value;
  if (value instanceof RegoNumber) return value.text;
  return String(value);
}

/**
 * The two paths of a rule: `shown`, the string path chain() prints (stopping before a non-scalar or
 * non-ground head segment), and `lookup`, L095's annotation path, whose keyOf form keys the program's
 * documentAnnotations map.
 */
function rulePaths(mod, rule) {
  const pkg = packagePath(mod);
  const head = rule.ref.head.name ?? rule.ref.head.value;
  const shown = [...pkg.map(segmentText), segmentText(head)];
  const lookup = [...pkg, head];
  for (const seg of rule.ref.path) {
    const value = groundValue(seg);
    if (value === undefined) break;
    lookup.push(value);
    if (Array.isArray(value)) break;
    shown.push(segmentText(value));
  }
  return { pkg, shown, lookup };
}

/** Every Call node under `node`, not descending into an else link (a link owns its own calls). */
function callsUnder(node, seen, out) {
  if (node === null || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) callsUnder(item, seen, out);
    return;
  }
  if (node.kind === 'Call') out.push(node);
  for (const [key, value] of Object.entries(node)) {
    if (key !== 'else') callsUnder(value, seen, out);
  }
}

/** Per program: each metadata Call node to the {mod, rule} that owns it (an else link is its own rule). */
const ownersByProgram = new WeakMap();

function ownerOf(program, call) {
  let owners = ownersByProgram.get(program);
  if (owners === undefined) {
    owners = new Map();
    for (const mod of program.modules ?? []) {
      for (const head of mod.rules ?? []) {
        for (let rule = head; rule !== null && rule !== undefined; rule = rule.else) {
          const calls = [];
          callsUnder(rule, new Set(), calls);
          for (const node of calls) if (!owners.has(node)) owners.set(node, { mod, rule });
        }
      }
    }
    ownersByProgram.set(program, owners);
  }
  return owners.get(call);
}

/** The current rule's first rule-scope annotation, or undefined when it has none. */
function ruleAnnotation(rule) {
  return (rule.annotations ?? []).find((annotation) => annotation.scope === 'rule');
}

/** rego.metadata.rule() for the rule owning `call`: its annotation object, {} when none, undefined in a query. */
function ruleValue(program, call) {
  const owner = ownerOf(program, call);
  if (owner === undefined) return undefined;
  const annotation = ruleAnnotation(owner.rule);
  return annotation === undefined ? objectOf() : annotationValue(annotation);
}

/** One chain node: {path} alone, or {path, annotations} when the annotation stands. */
function chainNode(path, annotation) {
  const pairs = [['path', arrayOf(path.map(segmentText))]];
  if (annotation !== undefined) pairs.push(['annotations', annotationValue(annotation)]);
  return objectOf(pairs);
}

/** rego.metadata.chain() for the rule owning `call`: rule, document, package, then subpackages prefixes. */
function chainValue(program, call) {
  const owner = ownerOf(program, call);
  if (owner === undefined) return undefined;
  const { pkg, shown, lookup } = rulePaths(owner.mod, owner.rule);
  const key = (path) => JSON.stringify(path.map((seg) => keyOf(seg)));
  const ruleAnnotations = (owner.rule.annotations ?? []).filter((a) => a.scope === 'rule');
  const nodes = ruleAnnotations.length === 0
    ? [chainNode(shown, undefined)]
    : ruleAnnotations.reverse().map((annotation) => chainNode(shown, annotation));
  const document = program.documentAnnotations?.get(key(lookup));
  if (document !== undefined) nodes.push(chainNode(shown, document));
  const pkgAnnotation = program.packageAnnotations?.get(key(pkg));
  if (pkgAnnotation !== undefined) nodes.push(chainNode(pkgAnnotation.path, pkgAnnotation));
  for (let len = pkg.length; len >= 1; len -= 1) {
    const sub = program.subpackagesAnnotations?.get(key(pkg.slice(0, len)));
    if (sub !== undefined) nodes.push(chainNode(sub.path, sub));
  }
  return arrayOf(nodes);
}

const VALUES = { 'rego.metadata.rule': ruleValue, 'rego.metadata.chain': chainValue };

/** The metadata value for `call`, or undefined (recording OPA's builtin error) in a query. */
function valueFor(call, env) {
  const name = call.target?.name;
  const valueOf = VALUES[name];
  if (valueOf === undefined) return undefined;
  if (!Array.isArray(call.args) || call.args.length > 1) {
    throw new InternalError('rego.metadata takes no arguments');
  }
  const value = valueOf(env.ctx.program, call);
  if (value === undefined) {
    // A builtin error, as OPA raises it: set aside like every builtin's, so it is undefined
    // ordinarily and thrown under --strict-builtin-errors.
    env.ctx.builtinErrors.push(regoError(
      CODES.evalBuiltin,
      `${name}: the ${name} function must only be called within the scope of a rule`,
    ));
    if (env.ctx.strict) throw env.ctx.builtinErrors[env.ctx.builtinErrors.length - 1];
  }
  return value;
}

/**
 * On the live core a special yields envs only (the call's value is `true`), so the value form
 * (`x := rego.metadata.rule()`, a nested call) is taken over by intercepting Call evaluation;
 * the literal form is intercepted too so a bare call holds exactly when OPA's does. The special
 * registration stays: the compiler's call checks skip specials, and any path that bypasses the
 * intercepts still gets the output-argument form.
 */
function* emit(call, env, asValue) {
  const value = valueFor(call, env);
  if (value === undefined) return;
  if (call.args.length > 0) {
    for (const e of match(call.args[0], value, env)) yield asValue ? [true, e] : e;
  } else yield asValue ? [value, env] : env;
}

function* metadataCall(call, env, next) {
  if (VALUES[call.target?.name] === undefined) yield* next();
  else yield* emit(call, env, true);
}

function* metadataLiteral(literal, env, next) {
  const call = literal.term;
  if (call?.kind !== 'Call' || VALUES[call.target?.name] === undefined) yield* next();
  else yield* emit(call, env, false);
}

const metadataSpecial = () => function* evaluateMetadata(call, env) {
  yield* emit(call, env, false);
};

intercept('node', 'Call', metadataCall);
intercept('literal', 'Expr', metadataLiteral);
defineSpecial('rego.metadata.rule', metadataSpecial());
defineSpecial('rego.metadata.chain', metadataSpecial());
