# L055-concat-split: `concat`, `split`, `strings.split_n`

Implements `concat(delimiter, array)`, `split(s, delimiter)`, and `strings.split_n(s, delimiter, n)`
matching OPA v1.23.0 (`v1/topdown/strings.go`).

## Semantics

- **`concat(delimiter, collection)`**:
  - Checks operand 1 is `string` (`concat: operand 1 must be string but got <type>`), then operand 2
    is `set` or `array` (`concat: operand 2 must be one of {set, array} but got <type>`).
  - Validates every element in index order (arrays) or `ast.Compare` order (sets); a non-string
    element raises `eval_type_error`:
    `concat: operand 2 must be <type> of strings but got <type> containing <elemType>`.
  - Joins the validated strings with `delimiter`, returning `""` for empty collections.

- **`split(s, delimiter)`**:
  - Checks operands 1 and 2 are `string` in order.
  - Non-empty `delimiter` splits `s` on every non-overlapping left-to-right occurrence (`""` yields
    `[""]`).
  - Empty `delimiter` splits `s` into individual Unicode code points (runes), returning `[]` for
    `""`, matching Go's `strings.Split`.

- **`strings.split_n(s, delimiter, n)`**:
  - Checks operand 1 (`string`), operand 2 (`string`), and operand 3 (`number`, then OPA `int64`
    via `util.Atoi64`: at most 19 characters after optional `-`, optional `.0...` fraction, no
    exponent, within `[-2^63, 2^63 - 1]`). Non-integer or out-of-range numbers raise
    `eval_type_error: strings.split_n: operand 3 must be integer number but got floating-point number`.
  - Returns `[]` when `n == 0`, the first `n` parts when `n > 0`, and the last `|n|` parts when
    `n < 0` (including `-2^63` without overflow).
