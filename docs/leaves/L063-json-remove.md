# L063-json-remove

One path syntax and one path tree for `json.filter` and `json.remove` (G03-json-paths):
a path is a `/`-joined string (leading slashes stripped) or an array of segment values;
objects walk by key, arrays by index string, sets by element. A terminal node keeps
(filter) or deletes (remove) its subtree whole. A statically ill-typed target or paths
argument is refused before evaluation (`rego_type_error`). The shared implementation
lives in `src/builtins/json-filter/paths.js`.
