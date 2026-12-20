# L039-rounding: abs, ceil, floor, round

OPA's arithUnary builtins (topdown/arithmetic.go). A number whose text util.Atoi64 reads as an int in the int32
window (digits, a point followed by zeros only: `3`, `-3.00`) is answered as an int: its magnitude for abs, itself
for the others. Any other number goes through Go's math/big.Float, read at 64 bits (builtins.NumberToFloat):

- abs drops the sign, keeping the precision;
- round adds 0.5 away from zero (at 64 bits), then truncates to an integer; ceil and floor truncate and step up or
  down when the truncation was below or above the value;
- the integer is then a big.Float again (SetInt: at least 64 bits, or the integer's bit length), and the result is
  FloatToNumber's text of the float: 'f' for an integer value, else the shortest 'g' (L038-arith's format).

A non-number is eval_type_error `<name>: operand 1 must be number but got <type>`.

Tests: `node --test test/L039-rounding.js`. Expected outcomes and messages follow OPA v1.23.0's source (v1/topdown).
