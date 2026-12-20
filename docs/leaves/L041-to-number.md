# L041-to-number

`to_number(x)` and `format_int(number, base)` in `src/builtins/to-number.js`, as OPA v1.23.0's
`builtinToNumber` (topdown/casts.go) and `builtinFormatInt` (topdown/strings.go) behave.

- `to_number`: `null` and `false` are `0`, `true` is `1`, a number is itself with its text kept.
  A string whose leading `+`/`-` characters stripped and lower-cased leave `inf`, `infinity` or
  `nan` is refused first: `to_number: operand 1 must be valid number string but got string`
  (`eval_type_error`), so `--inf` and `+-NaN` are that error too. Any other string goes through
  Go's `strconv.ParseFloat(s, 64)` grammar (decimal and hex floats, underscores between digits):
  a syntax error or a float64 overflow is `eval_builtin_error`
  `to_number: strconv.ParseFloat: parsing "<s>": invalid syntax` (or `value out of range`),
  underflow is no error. A passing string is the number's own exact text
  (`to_number("-42.0")` is `-42.0`; a 30-digit integer string keeps every digit), except that an
  exponent form below 2^-100001 as a big.Float is `to_number: invalid number: number too big`
  (OPA's `ast.NumberChecked`), and the spellings that are not JSON number text (`+42`, `.5`, `5.`,
  `042`, `1_000`, `0x1.8p1`) are written in the nearest JSON spelling of the same exact value,
  since a `RegoNumber` holds JSON text only. A collection operand is
  `to_number: operand 1 must be one of {null, boolean, number, string} but got array`
  (object/set likewise).
- `format_int`: both operands must be numbers, checked in order
  (`format_int: operand 1 must be number but got string`). The base is matched by its text,
  exactly `2`, `8`, `10` or `16`; `16.0`, `1e1` and `199` are all
  `format_int: operand 2 must be one of {2, 8, 10, 16}` (`eval_type_error`). An input written as
  a plain integer is formatted exactly at any size (`format_int(18446744073709551617, 16)` is
  `"10000000000000001"`, negatives likewise). Any other spelling (`15.9`, `-15.9`, `1e3`) is read
  as OPA's 64-bit-precision big.Float, rounded to nearest even, then truncated toward zero, so
  `format_int(-15.9, 16)` is `"-f"` and `format_int(0.99999999999999999999, 10)` is `"1"`.

Errors are always thrown; loose, the evaluator leaves the call undefined, strict, it reports the
error. Neither name is in the evaluator's `SIMPLE_BUILTINS` stopgap, so registering the two table
entries is the whole wiring.
