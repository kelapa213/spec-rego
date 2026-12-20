// L053-object-subset. Only object fields recurse. Array elements and set members match whole.
import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';

// Prefix lengths let an overlapping array match continue without rescanning its input.
function includesRun(values, pattern) {
  if (pattern.length === 0) return true;
  if (values.length < pattern.length) return false;
  const prefix = [0];
  function advance(length, item) {
    while (length && !equal(pattern[length], item)) length = prefix[length - 1];
    return equal(pattern[length], item) ? length + 1 : length;
  }
  for (let i = 1; i < pattern.length; i++) prefix.push(advance(prefix[i - 1], pattern[i]));
  let length = 0;
  for (const item of values) {
    length = advance(length, item);
    if (length === pattern.length) return true;
  }
  return false;
}

function contains(whole, part, topLevel) {
  if (isObject(whole) && isObject(part)) {
    if (part.size > whole.size) return false;
    for (const [key, value] of part) {
      const found = whole.get(key);
      if (found === undefined || !contains(found, value, false)) return false;
    }
    return true;
  }
  if (isSet(whole) && isSet(part)) return part.values().every(item => whole.has(item));
  if (isArray(whole) && isArray(part)) return includesRun(whole, part);
  if (!topLevel) return equal(whole, part);
  if (isArray(whole) && isSet(part)) {
    // OPA 1.23 counts matching occurrences, including repeats. Its success check
    // runs only after visiting an element, even when the requested set is empty.
    let hits = 0;
    return whole.some(item => {
      if (part.has(item)) hits++;
      return hits === part.size;
    });
  }
  throw regoError(CODES.evalType,
    'object.subset: both arguments object.subset must be of the same type or array and set');
}

defineBuiltin('object.subset', { fn: ([whole, part]) => contains(whole, part, true) });
