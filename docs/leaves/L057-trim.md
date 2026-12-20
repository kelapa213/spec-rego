# L057-trim

`trim`, `trim_left`, `trim_right`, `trim_prefix`, `trim_suffix`, `trim_space`.

OPA's six are Go's `strings.Trim`, `TrimLeft`, `TrimRight`, `TrimPrefix`, `TrimSuffix` and `TrimSpace`. The
first three take a cutset: a set of runes, not a substring, so every leading (or trailing) rune in the cutset
goes, in any order and any number of times; an empty cutset cuts nothing. `trim_prefix` and `trim_suffix`
take one exact affix, removed once when the string has it and left alone when it does not. `trim_space` cuts
by Go's `unicode.IsSpace` — the Latin-1 spaces `\t`, `\n`, `\v`, `\f`, `\r`, ` `, U+0085 and U+00A0, and the
Unicode White_Space runes beyond them (25 code points whole). It is not JavaScript's `\s` or `trim`, which
also take U+FEFF, and it does not take U+200B or U+180E.

A string here is well-formed, so spreading it gives its code points, Go's runes; a cutset spread the same way
is the set of runes Go builds. A non-string operand is the catalogue's type error: `rego_type_error` when the
compiler knows the type, `eval_type_error` (`<name>: operand N must be string but got <type>`) at evaluation,
undefined without `--strict-builtin-errors`.
