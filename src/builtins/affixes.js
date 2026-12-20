// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match. Its row is in
// DESIGN.md "Leaves".
//
// OPA's startswith and endswith (topdown/strings.go) are Go's strings.HasPrefix and strings.HasSuffix.
// The any_*_match pair takes a string, an array of strings or a set of strings on either side and answers
// whether some string of the first side has some string of the second as a prefix (or suffix); an empty
// affix matches every string, as in Go. A side of another type, or holding a non-string, is refused in
// OPA's words.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

function stringsOf(name, pos, x) {
  operandOf(name, pos, x, 'string', 'set', 'array');
  if (typeName(x) === 'string') return [x];
  const items = typeName(x) === 'set' ? x.values() : x;
  for (const item of items) {
    if (typeName(item) !== 'string') throw operandElementError(name, pos, x, item, 'string');
  }
  return items;
}

function anyMatch(name, a, b, matches) {
  const strings = stringsOf(name, 1, a);
  const affixes = stringsOf(name, 2, b);
  return strings.some((s) => affixes.some((affix) => matches(s, affix)));
}

defineBuiltin('startswith', {
  fn: ([s, prefix]) => operandOf('startswith', 1, s, 'string').startsWith(operandOf('startswith', 2, prefix, 'string')),
});
defineBuiltin('endswith', {
  fn: ([s, suffix]) => operandOf('endswith', 1, s, 'string').endsWith(operandOf('endswith', 2, suffix, 'string')),
});
defineBuiltin('strings.any_prefix_match', {
  fn: ([a, b]) => anyMatch('strings.any_prefix_match', a, b, (s, p) => s.startsWith(p)),
});
defineBuiltin('strings.any_suffix_match', {
  fn: ([a, b]) => anyMatch('strings.any_suffix_match', a, b, (s, p) => s.endsWith(p)),
});
