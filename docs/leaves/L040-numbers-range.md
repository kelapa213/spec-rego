# L040-numbers-range: numbers.range, numbers.range_step

`numbers.range(start, stop)` returns the inclusive array of integers from `start` to `stop`, ascending when
`start <= stop` and descending otherwise. `numbers.range_step(start, stop, step)` does the same by `step` in the
direction of `stop`; `step` must be a positive integer. All three operands must be integers: a number with a
fractional value (including a non-integer decimal or exponent form) is a floating-point `eval_type_error`, any other
type is an integer `eval_type_error`, and a non-positive step is an `eval_builtin_error`. Values are exact
arbitrary-precision integers, and results are printed as plain integer texts.

Implemented in `src/builtins/numbers-range.js` (ported from OPA v1.23.0 `v1/topdown/numbers.go` and
`v1/topdown/builtins/builtins.go`, Apache-2.0; see `NOTICE.md`).
