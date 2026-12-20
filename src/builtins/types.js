// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and its siblings, builtinTypeName) answer for every
// value and refuse none: the catalogue declares the one operand `any`, so no call throws, strict or not, and an
// is_* call is false exactly when the value is of another of the seven types. core/value.js's typeName() is OPA's
// ast.ValueName, so each builtin here is one reading of it: type_name returns it, and each is_* compares it with
// its own name. A set is not an object and an object is not a set, as typeName already tells them apart.

import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

const is = (name) => ({ fn: ([v]) => typeName(v) === name });

defineBuiltin('is_array', is('array'));
defineBuiltin('is_boolean', is('boolean'));
defineBuiltin('is_null', is('null'));
defineBuiltin('is_number', is('number'));
defineBuiltin('is_object', is('object'));
defineBuiltin('is_set', is('set'));
defineBuiltin('is_string', is('string'));
defineBuiltin('type_name', { fn: ([v]) => typeName(v) });
