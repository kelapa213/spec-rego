// L062-json-filter: json.filter (DESIGN.md "Leaves") — the target object kept to just the
// subtrees its paths name. The path syntax, tree and walk are G03-json-paths' shared
// ./json-filter/paths.js; operand errors are OPA's, thrown for the evaluator to make the
// call undefined or fatal by the case's strictness.

import { defineJsonPaths } from './json-filter/paths.js';

defineJsonPaths('json.filter', true);
