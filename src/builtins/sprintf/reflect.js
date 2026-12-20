// What fmt prints for a *big.Int it cannot hand to the value's Format method (only inside %!w(...), as Go's badVerb
// prints with reflection): &{neg [words]} with %v, &{neg:... abs:[...]} with %+v, &big.Int{neg:..., abs:big.nat{0x...}} with
// %#v, the words little-endian uint64s. After Go's fmt/print.go printValue: Copyright The Go Authors, BSD-3-Clause.

const WORD = 2n ** 64n;

function words(x) {
  const out = [];
  for (let m = x < 0n ? -x : x; m > 0n; m /= WORD) out.push(m % WORD);
  return out;
}

function printWord(p, w) {
  if (p.f.sharpV) {
    const sharp = p.f.sharp;
    p.f.sharp = true;
    p.fmtInteger(w, false, 16, 'v', false);
    p.f.sharp = sharp;
  } else p.fmtInteger(w, false, 10, 'v', false);
}

/** The reflection form of the *big.Int `x`. */
export function bigStruct(p, x) {
  const f = p.f;
  const named = f.plusV || f.sharpV;
  p.out += f.sharpV ? '&big.Int{' : '&{';
  if (named) p.out += 'neg:';
  p.pad(x < 0n ? 'true' : 'false');
  p.out += f.sharpV ? ', ' : ' ';
  if (named) p.out += 'abs:';
  p.out += f.sharpV ? 'big.nat{' : '[';
  words(x).forEach((w, i) => {
    if (i > 0) p.out += f.sharpV ? ', ' : ' ';
    printWord(p, w);
  });
  p.out += f.sharpV ? '}}' : ']}';
}
