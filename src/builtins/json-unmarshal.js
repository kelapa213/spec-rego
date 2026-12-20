// L067-json-unmarshal: json.unmarshal, json.is_valid, Go's messages for a bad text. Its row is in DESIGN.md "Leaves".
// OPA v1.23.0 decodes with util.UnmarshalJSON (Go 1.27's encoding/json, a Decoder with UseNumber: the first value, and
// then one more token must be nothing or a null), then turns the result into a Rego value with ast.InterfaceToValue,
// whose ast.NumberChecked refuses a number with a huge exponent. json.is_valid is Go's json.Valid on the text, false for
// an operand that is not a string.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { firstRefusal } from './json-unmarshal/numbers.js';
import { JsonTextError, decodeFirst, isValidText } from './json-unmarshal/scan.js';

/** unmarshal(name, text): the value of the JSON `text`; throws the eval_builtin_error of the builtin `name`. */
export function unmarshal(name, text) {
  let value;
  try {
    value = decodeFirst(text);
  } catch (e) {
    if (e instanceof JsonTextError) throw builtinError(name, e.message);
    throw e;
  }
  const why = firstRefusal(value);
  if (why !== null) throw builtinError(name, `invalid number: ${why}`);
  return value;
}

defineBuiltin('json.unmarshal', {
  fn: ([text]) => unmarshal('json.unmarshal', operandOf('json.unmarshal', 1, text, 'string')),
});

defineBuiltin('json.is_valid', { fn: ([text]) => typeof text === 'string' && isValidText(text) });
