// L050-object-get-keys: object.get (a key or a path) and object.keys (DESIGN.md "Leaves"). A non-array
// second operand is one key looked up in the object; an array is a path walked step by step, through
// objects by key, through arrays by integer index and through sets by membership (the key itself
// stands for the step), and any step that cannot be taken yields the default operand instead. An empty
// path yields the object itself. object.keys is the set of the object's keys. An array index is OPA's
// integer operand: no exponent form, at most 19 characters besides the sign, inside int64.

import { isInteger, toBigInt } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, isSet, setOf } from '../core/value.js';

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

// The int64 a key names as an array index, or null when OPA would not read it as one.
function indexOf(key) {
  if (!isNumber(key) || /[eE]/.test(key.text) || key.text.replace('-', '').length > 19) return null;
  if (!isInteger(key)) return null;
  const value = toBigInt(key);
  return value === null || value < INT64_MIN || value > INT64_MAX ? null : value;
}

// One path step from `current` under `key`: the value reached, or undefined when the step cannot be taken
// (undefined is no Rego value, so it marks the miss unambiguously).
function step(current, key) {
  if (isObject(current)) return current.get(key);
  if (isArray(current)) {
    const index = indexOf(key);
    if (index === null || index < 0n || index >= BigInt(current.length)) return undefined;
    return current[Number(index)];
  }
  if (isSet(current)) return current.has(key) ? key : undefined;
  return undefined;
}

defineBuiltin('object.get', {
  fn: ([object, key, fallback]) => {
    operandOf('object.get', 1, object, 'object');
    if (!isArray(key)) {
      const value = step(object, key);
      return value === undefined ? fallback : value;
    }
    let current = object;
    for (const segment of key) {
      current = step(current, segment);
      if (current === undefined) return fallback;
    }
    return current;
  },
});

defineBuiltin('object.keys', {
  fn: ([object]) => {
    operandOf('object.keys', 1, object, 'object');
    return setOf(object.keys());
  },
});
