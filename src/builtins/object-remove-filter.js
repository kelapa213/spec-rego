// L051-object-remove-filter: object.remove drops, and object.filter keeps, the entries of an object whose keys are in
// the second operand: the items of an array or a set, or the keys of an object. object.filter walks the larger side, so
// a key written differently in the two (1 and 1.0) comes out as that side writes it.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isObject, objectOf, setOf } from '../core/value.js';

const selecting = (select) => ([object, keys], { name }) => {
  operandOf(name, 1, object, 'object');
  const listed = operandOf(name, 2, keys, 'object', 'set', 'array');
  return objectOf(select(object, setOf(isObject(listed) ? listed.keys() : listed)));
};

function keep(object, named) {
  if (object.size < named.size) return named.values().filter((key) => object.has(key)).map((key) => [key, object.get(key)]);
  return object.entries().filter(([key]) => named.has(key));
}

defineBuiltin('object.remove', { fn: selecting((object, named) => object.entries().filter(([key]) => !named.has(key))) });
defineBuiltin('object.filter', { fn: selecting(keep) });
