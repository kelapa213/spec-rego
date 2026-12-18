# L061-sprintf

Go `fmt.Sprintf` over Rego values: verbs, flags, width, precision, explicit indexes, and
Go's own bad-verb/missing/extra spellings in the result. Arguments convert as OPA converts
them (non-number non-string becomes its Rego text; numbers become int64, *big.Int, or
float64 by their text). A statically non-string format or non-array argument list is
refused before evaluation (`rego_type_error`), judged in `sprintf/check.js`; float
formatting lives in `sprintf/float.js`, integer/string forms in `sprintf/text.js`.
