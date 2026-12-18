// L061-sprintf: OPA's static refusal for sprintf, judged once every compile stage has
// passed (rego_type_error, before evaluation, strict or not). The declaration is
// (string, array[any]): a format that faces as a non-string or an argument list that faces
// as a non-array is refused. The core's call check sees only scalar/call evidence, so
// composite literals are judged here; a term whose kind is not on its face (var, ref,
// any-result call) is left to the runtime operand errors.

import { walk } from '../../core/ast-walk.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { afterStages } from '../../core/compile.js';
import { CODES, regoError } from '../../core/errors.js';
import { typeName } from '../../core/value.js';

const TERM_KIND = { ArrayTerm: 'array', ArrayCompr: 'array', SetTerm: 'set', SetCompr: 'set',
  ObjectTerm: 'object', ObjectCompr: 'object', Template: 'string' };
function faceKind(term) {
  if (term?.kind === 'Scalar') return typeName(term.value);
  if (term?.kind === 'Call' && term.target?.kind === 'builtin') {
    const r = catalogueEntry(term.target.name)?.decl.result;
    return r && r.kind !== 'any' ? r.kind : null;
  }
  return TERM_KIND[term?.kind] ?? null;
}

afterStages((program) => {
  walk([...program.modules, ...program.query], (node) => {
    if (node.kind !== 'Call' || node.target?.kind !== 'builtin' || node.target.name !== 'sprintf') return;
    const [format, args] = node.args;
    const fk = faceKind(format);
    const ak = faceKind(args);
    if ((fk !== null && fk !== 'string') || (ak !== null && ak !== 'array')) {
      throw regoError(CODES.type, 'sprintf: invalid argument(s)');
    }
  });
});
