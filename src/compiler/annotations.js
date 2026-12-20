// L095-annotations: METADATA comment blocks — their YAML, scopes and placement, the annotation errors
// (DESIGN.md "Leaves" and "Compile stages"). Measured against OPA v1.23.0 (see LAPORAN-REGO-PHASE-6-L095.md):
//
// - A block opens at a comment in column 1 matching `#\s*METADATA` (anything may follow) and takes the following
//   column-1 comment lines as its YAML (the `# ` prefix stripped), until a blank line, code, an indented comment
//   or the next METADATA marker. An indented or trailing marker is an ordinary comment. A block whose YAML text
//   is only whitespace is refused: `expected METADATA block, found whitespace`.
// - The block attaches to the next package, import or rule. Before a package its default scope is `package`,
//   before a rule `rule`; before an import, inside a rule (its body, before an `else`), or at end of file there
//   is no valid default and OPA refuses the scope. An explicit scope must fit the target: rule/document on a
//   rule, package/subpackages on a package. `entrypoint: true` with no explicit scope on a rule makes the scope
//   `document`; with an explicit rule/subpackages scope it is refused.
// - Field and scope refusals are rego_parse_error, as in OPA's parser; redeclared package/subpackages/document
//   annotations (one per path, across modules, in file-name order) and uncompilable inline schemas are
//   rego_type_error, the redeclared message naming the first block `module-<i>.rego:<line>`.
//
// What L096-metadata reads: `program.annotations` (every annotation, file-name module order), each
// `{scope, path, module, line, rule, title?, description?, authors?, organizations?, related_resources?,
// schemas?, custom?, entrypoint?, definitions?}` with empty fields omitted, `path` the target's path (package
// path, or package path plus the rule head's ground prefix), `rule` the Rule node for rule/document scope else
// null; `rule.annotations` and `module.annotations` hold the same objects attached to that rule/module;
// `program.packageAnnotations` / `program.subpackagesAnnotations` / `program.documentAnnotations` are Maps from
// JSON.stringify(path.map(keyOf)) to the one annotation of that scope at that path. A schema entry is
// `{path, definition}` (definition a plain Map) or `{path, schema}` (the reference's segments); an `output`
// entry beside an `input` one carries `output: true`. `custom` is a Rego value (objectOf/RegoNumber).

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { onStageError } from '../core/compile.js';
import { tokenize } from '../lexer/lexer.js';
import { keyOf } from '../core/value.js';
import { parseYaml } from './annotations/yaml.js';
import { annotationFields, schemaCompileErrors } from './annotations/fields.js';

const MARKER = /^#\s*METADATA/;
const SCOPES = ['rule', 'document', 'package', 'subpackages'];

/** The METADATA blocks of a module: {line, yaml} in source order, from the lexer's comments. */
function blocksOf(mod) {
  const comments = (mod.comments ?? []).filter((c) => c.col === 1);
  const blocks = [];
  for (let i = 0; i < comments.length; i += 1) {
    if (!MARKER.test(comments[i].text)) continue;
    const lines = [];
    let j = i + 1;
    while (j < comments.length && comments[j].line === comments[j - 1].line + 1 && !MARKER.test(comments[j].text)) {
      lines.push(comments[j].text.startsWith('# ') ? comments[j].text.slice(2) : comments[j].text.slice(1));
      j += 1;
    }
    blocks.push({ line: comments[i].line, yaml: lines.join('\n') });
    i = j - 1;
  }
  return blocks;
}

/**
 * The source spans of a module's package, imports and rules, in order: {kind, start, end, node} in
 * absolute source lines. On the live core `mod.text` starts at the package keyword (leading comments
 * are cut), while comment/rule lines are absolute, so the package line is recovered by aligning the
 * comments inside `mod.text` as a suffix of `mod.comments`.
 */
function spansOf(mod) {
  const { tokens, comments } = tokenize(mod.text);
  const all = mod.comments ?? [];
  let packageLine = 1;
  // Anchor on the first rule: its absolute line vs its line inside mod.text gives the
  // leading-lines shift directly (trailing comments are cut from mod.text, so comment
  // alignment alone would mistake a dangling end-of-file block for a leading one).
  const anchor = (mod.rules ?? []).find((r) => typeof r.line === "number" && r.text && mod.text.includes(r.text));
  if (anchor) {
    packageLine = anchor.line - mod.text.slice(0, mod.text.indexOf(anchor.text)).split('\n').length + 1;
  } else if (comments.length > 0 && all.length >= comments.length) {
    const tail = all.slice(all.length - comments.length);
    if (tail.every((c, i) => c.text === comments[i].text && c.col === comments[i].col)) {
      packageLine = tail[0].line - comments[0].line + 1;
    }
  } else if (all.length > 0) {
    packageLine = all[all.length - 1].line + 1;
  }
  const endLine = (start, text) => start + (text ?? '').split('\n').length - 1;
  const spans = [{ kind: 'package', start: packageLine, end: endLine(packageLine, mod.package.text), node: mod.package }];
  const importTokens = tokens.filter((t) => t.type === 'keyword' && t.value === 'import');
  (mod.imports ?? []).forEach((imp, i) => {
    const start = packageLine + (importTokens[i]?.line ?? 1) - 1;
    spans.push({ kind: 'import', start, end: endLine(start, imp.text), node: imp });
  });
  for (const rule of mod.rules ?? []) {
    spans.push({ kind: 'rule', start: rule.line, end: endLine(rule.line, rule.text), node: rule });
    for (let link = rule.else; link; link = link.else) {
      if (link.line) spans.push({ kind: 'else', start: link.line, end: endLine(link.line, link.text), node: link });
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

/** The target of a block at `line`: the next span, or null inside a span / at end of file. */
function targetOf(spans, line) {
  for (const span of spans) {
    if (line >= span.start && line <= span.end) return null;
    if (span.start > line) return span.kind === 'else' ? null : span;
  }
  return null;
}

/** The ground value of a ref segment term, or undefined when it is not ground. */
function groundValue(term) {
  if (term === null || typeof term !== 'object') return undefined;
  if (term.kind === 'Scalar') return term.value;
  if (term.kind === 'Var') return undefined;
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    const items = term.items.map(groundValue);
    return items.includes(undefined) ? undefined : items;
  }
  return undefined;
}

/** A package ref's path segments. */
function packagePath(mod) {
  // Live parser: package ref head is `data`, path holds the package segments.
  const head = mod.package.head.name ?? mod.package.head.value;
  const path = head === 'data' ? [] : [head];
  for (const seg of mod.package.path) path.push(groundValue(seg) ?? seg.text);
  return path;
}

/** A rule's annotation path: the package path plus the head ref's ground prefix. */
function rulePath(mod, rule) {
  const path = [...packagePath(mod), rule.ref.head.name ?? rule.ref.head.value];
  for (const seg of rule.ref.path) {
    const value = groundValue(seg);
    if (value === undefined) break;
    path.push(value);
  }
  return path;
}

function scopeErrors(fields, target) {
  const errors = [];
  const have = target === null ? '' : target.kind;
  const scope = fields.scope;
  if (scope !== '' && !SCOPES.includes(scope)) {
    errors.push(`invalid annotation scope '${scope}'. Use one of 'rule', 'document', 'package', or 'subpackages'`);
    return { errors, scope: null };
  }
  if (scope === '' && have !== 'package' && have !== 'rule') {
    errors.push(`invalid annotation scope '${have}'. Use one of 'rule', 'document', 'package', or 'subpackages'`);
    if (fields.entrypoint) {
      errors.push(`annotation entrypoint applied to non-document or package scope '${have}'`);
    }
    return { errors, scope: null };
  }
  const effective = scope !== '' ? scope : have === 'rule' && fields.entrypoint ? 'document' : have;
  const fits = effective === 'rule' || effective === 'document' ? have === 'rule' : have === 'package';
  if (!fits) {
    const want = effective === 'rule' || effective === 'document' ? 'rule' : 'package';
    errors.push(`annotation scope '${effective}' must be applied to ${want}${have === '' ? '' : ` (have ${have})`}`);
    return { errors, scope: null };
  }
  if (fields.entrypoint && effective !== 'document' && effective !== 'package') {
    errors.push(`annotation entrypoint applied to non-document or package scope '${effective}'`);
    return { errors, scope: null };
  }
  return { errors, scope: effective };
}

function annotationOf(fields, scope, mod, moduleIndex, line, target) {
  const annotation = {
    scope,
    path: target.kind === 'package' ? packagePath(mod) : rulePath(mod, target.node),
    module: moduleIndex,
    line,
    rule: target.kind === 'rule' ? target.node : null,
  };
  if (fields.title) annotation.title = fields.title;
  if (fields.description) annotation.description = fields.description;
  if (fields.authors?.length > 0) annotation.authors = fields.authors;
  if (fields.organizations?.length > 0) annotation.organizations = fields.organizations;
  if (fields.related_resources?.length > 0) annotation.related_resources = fields.related_resources;
  if (fields.schemas?.length > 0) annotation.schemas = fields.schemas;
  if (fields.custom !== undefined && !fields.customEmpty) annotation.custom = fields.custom;
  if (fields.entrypoint) annotation.entrypoint = true;
  if (fields.definitions !== undefined) annotation.definitions = fields.definitions;
  return annotation;
}

/** The indices of `modules` in file-name order: module-<i>.rego compared as strings, as OPA sorts them. */
function moduleOrder(count) {
  return Array.from({ length: count }, (_, i) => i)
    .sort((a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0));
}

/** One module's blocks read and validated: {annotations, parseErrors} in source order. */
function readModule(mod, moduleIndex) {
  const annotations = [];
  const parseErrors = [];
  const blocks = blocksOf(mod);
  if (blocks.length === 0) return { annotations, parseErrors };
  const spans = spansOf(mod);
  for (const block of blocks) {
    if (block.yaml.trim() === '') {
      parseErrors.push({ code: CODES.parse, message: 'expected METADATA block, found whitespace' });
      continue;
    }
    let fields;
    try {
      fields = annotationFields(parseYaml(block.yaml));
    } catch (err) {
      parseErrors.push({ code: CODES.parse, message: err.message });
      continue;
    }
    const target = targetOf(spans, block.line);
    const { errors, scope } = scopeErrors(fields, target);
    for (const message of errors) parseErrors.push({ code: CODES.parse, message });
    if (scope === null) continue;
    const annotation = annotationOf(fields, scope, mod, moduleIndex, block.line, target);
    annotation.fields = fields;
    annotations.push(annotation);
  }
  return { annotations, parseErrors };
}

const REDECLARED = { package: 'package', subpackages: 'subpackages', document: 'document' };

/** parseAnnotations(program): the `annotations` stage: each METADATA block read and attached to its rule, package or document. */
export function parseAnnotations(program) {
  const modules = program.modules ?? [];
  const perModule = modules.map((mod, i) => readModule(mod, i));
  const parseErrors = perModule.flatMap((r) => r.parseErrors);
  if (parseErrors.length > 0) throw compileErrors(parseErrors);

  const ordered = moduleOrder(modules.length).flatMap((i) => perModule[i].annotations);
  const seen = { package: new Map(), subpackages: new Map(), document: new Map() };
  const typeErrors = [];
  for (const annotation of ordered) {
    const table = seen[annotation.scope];
    if (table === undefined) continue;
    const key = JSON.stringify(annotation.path.map((seg) => keyOf(seg)));
    const first = table.get(key);
    if (first === undefined) table.set(key, annotation);
    else {
      typeErrors.push({
        code: CODES.type,
        message: `${REDECLARED[annotation.scope]} annotation redeclared: module-${first.module}.rego:${first.line}`,
        module: annotation.module,
        line: annotation.line,
      });
    }
  }
  if (typeErrors.length > 0) {
    typeErrors.sort((a, b) => a.module - b.module || a.line - b.line);
    throw compileErrors(typeErrors.map(({ code, message }) => ({ code, message })));
  }
  const schemaErrors = ordered.flatMap((a) => schemaCompileErrors(a.fields))
    .map((message) => ({ code: CODES.type, message }));
  if (schemaErrors.length > 0) throw compileErrors(schemaErrors);

  program.annotations = ordered;
  program.packageAnnotations = seen.package;
  program.subpackagesAnnotations = seen.subpackages;
  program.documentAnnotations = seen.document;
  // Attached non-enumerably: other stages walk AST nodes generically, and an enumerable back-reference
  // (annotation.rule) would cycle that walk. Direct access (rule.annotations) still reads them.
  for (const mod of modules) {
    Object.defineProperty(mod, 'annotations', { value: [], writable: true, configurable: true });
  }
  for (const annotation of ordered) {
    delete annotation.fields;
    const rule = annotation.rule;
    Object.defineProperty(annotation, 'rule', { value: rule, writable: true, configurable: true });
    if (rule !== null) {
      if (!Object.hasOwn(rule, 'annotations')) {
        Object.defineProperty(rule, 'annotations', { value: [], writable: true, configurable: true });
      }
      rule.annotations.push(annotation);
    } else {
      modules[annotation.module].annotations.push(annotation);
    }
  }
}

defineStage('annotations', parseAnnotations);

// OPA reads annotations at parse time, so an annotation parse error beats any
// compile-stage error (unsafe var, type, ...) that an earlier stage raises.
onStageError((stage, error, program) => {
  if (stage === 'annotations') return false;
  const parseErrors = (program.modules ?? []).flatMap((mod, i) => {
    try { return readModule(mod, i).parseErrors; } catch { return []; }
  });
  if (parseErrors.length > 0) throw compileErrors(parseErrors);
  return false;
});
