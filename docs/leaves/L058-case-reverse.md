# L058-case-reverse: `lower`, `upper`, `strings.reverse`

Implements `lower(s)`, `upper(s)`, and `strings.reverse(s)` matching OPA v1.23.0
(`v1/topdown/strings.go` and Go 1.27.4 `strings.ToLower` / `strings.ToUpper`).

## Semantics

- **`lower(s)`**:
  - Checks operand 1 is `string` (`eval_type_error: lower: operand 1 must be string but got <type>`).
  - Maps each Unicode code point (rune) independently using Go 1.27.4's `unicode.ToLower` range
    table (`src/builtins/case-reverse/tables.js`), matching Go's `strings.ToLower` without
    1-to-many expansions (`İ` -> `i`) or context-sensitive final sigma rules (`ΟΔΥΣΣΕΥΣ` ->
    `οδυσσευσ`).

- **`upper(s)`**:
  - Checks operand 1 is `string` (`eval_type_error: upper: operand 1 must be string but got <type>`).
  - Maps each Unicode code point (rune) independently using Go 1.27.4's `unicode.ToUpper` range
    table (`src/builtins/case-reverse/tables.js`), matching Go's `strings.ToUpper` without
    1-to-many expansions (`ß` -> `ß`, `ﬁ` -> `ﬁ`, `ŉ` -> `ŉ`) while mapping simple 1-to-1 letters
    (`ſ` -> `S`, `ς` -> `Σ`, supplementary scripts).

- **`strings.reverse(s)`**:
  - Checks operand 1 is `string`
    (`eval_type_error: strings.reverse: operand 1 must be string but got <type>`).
  - Reverses `s` by Unicode code points (runes), preserving UTF-16 surrogate pairs and reversing
    combining marks/variation selectors individually as Go's `[]rune` reversal does.
