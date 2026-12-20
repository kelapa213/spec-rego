# L065-json-marshal: json.marshal

`json.marshal(x)` is the compact JSON text Go's encoding/json writes for `x`, as OPA v1.23.0 gives it. Numbers keep
the text they were written with (`1.50`, `1e3`, `-0`), sets become arrays in set order, and objects write their keys
as strings, a non-string key becoming its own JSON text (`{[1]: 2}` is `{"[1]":2}`), sorted by code point. Strings
escape `<`, `>`, `&`, U+2028 and U+2029 as `\u003c` etc. (Go's HTML-safe encoder), control characters as `\b \f \n
\r \t` or `\u00XX`; other characters, U+007F included, are written as they are.

Tests: `test/L065-json-marshal.js` (expected outcomes are OPA v1.23.0's).
