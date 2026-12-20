# L044-sum-product: sum, product

`sum` and `product`, as OPA v1.23.0's `builtinSum` and `builtinProduct` (`topdown/aggregates.go`) compute them.

- **Operand.** The operand must be an array or a set (`<name>: operand 1 must be one of {set, array} but got
  <type>`). An array is read in order and a set in set order, so equal elements of a set (`1`, `1.0`) count once.
- **Integers.** When every element is a number of integer value (`builtins.NumberToInt`, so `1.0` and `1e3` count),
  the result is the exact integer (`exactIntAccumulate`). `sum` has an int fast path first, which gives the same.
  The empty sum is `0` and the empty product is `1`.
- **Other numbers.** Otherwise the elements go through `big.Float` (L038-arith's `arith/bigfloat.js`), and the first
  non-number is `<name>: operand 1 must be <array|set> of numbers but got <array|set> containing <type>`.
  - `sum` adds into a zero float, whose precision becomes 64 bits on its first addition.
  - `product` multiplies into `big.NewFloat(1)`, which keeps that constant's 53 bits. So `product([0.1, 3])` is
    `0.30000000000000004`, while `sum([0.1, 0.2])` is `0.3`.
  - The result prints as `FloatToNumber` writes it (`arith/format.js`).

I checked this against OPA v1.23.0 on the public examples and 92 probes (strict and not) of integer spellings,
int64 overflow, huge and tiny values, the two precisions, sets, and operand errors. Tests: `test/L044-sum-product.js`.

One house test stops passing with this leaf: `test/L035-type-check.js`, "a ground set literal argument is checked
element by element", expects `sum` to be the stub (`spec_rego_not_implemented`). With `sum` built, `sum({1, s})`
evaluates and is undefined. That test is L035-type-check's own file, outside this leaf's paths.
