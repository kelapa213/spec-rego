// L061-sprintf: Go's float formatting (strconv.FormatFloat as fmt drives it) over a double:
// %e %f %g and %v (which is %g at the smallest precision that round-trips), %b (the exact
// mantissa and binary exponent) and %x (hexadecimal). Rounding is exact: the double's exact
// decimal expansion is rounded half-to-even at the precision asked, as Go rounds it.

const view = new DataView(new ArrayBuffer(8));

/** The parts of a double: sign, the integer mantissa and the binary exponent, value = mantissa x 2^exp. */
export function partsOf(x) {
  view.setFloat64(0, x);
  const hi = view.getUint32(0);
  const lo = view.getUint32(4);
  const sign = hi >= 0x80000000 ? -1 : 1;
  const biased = (hi >>> 20) & 0x7ff;
  let mantissa = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  if (biased === 0) return { sign, mantissa, exp: -1074, biased };
  mantissa |= 1n << 52n;
  return { sign, mantissa, exp: biased - 1075, biased };
}

/** The exact decimal of |x| as {digits, exp}: value = digits[0].digits[1..] x 10^exp, digits[0] nonzero. */
function exactDecimal(x) {
  const { mantissa, exp } = partsOf(x);
  if (mantissa === 0n) return { digits: '0', exp: 0 };
  let digits;
  let point;
  if (exp >= 0) {
    digits = (mantissa << BigInt(exp)).toString();
    point = digits.length;
  } else {
    digits = (mantissa * 5n ** BigInt(-exp)).toString();
    point = digits.length + exp;
  }
  digits = digits.replace(/0+$/, '') || '0';
  return { digits, exp: point - 1 };
}

/** The shortest decimal that round-trips to |x| (JavaScript's String, Go's smallest digits), same shape. */
function shortestDecimal(x) {
  const text = String(Math.abs(x));
  const [mantissa, expText] = text.split('e');
  const [whole, frac = ''] = mantissa.split('.');
  const all = whole + frac;
  const lead = all.search(/[1-9]/);
  if (lead < 0) return { digits: '0', exp: 0 };
  const digits = all.slice(lead).replace(/0+$/, '');
  const exp = whole.length - lead - 1 + (expText === undefined ? 0 : Number(expText));
  return { digits, exp };
}

/** `dec` rounded to `n` significant digits, half-to-even on the exact digits; padded with zeros to n. */
function roundSig(dec, n) {
  let { digits, exp } = dec;
  if (digits.length <= n) return { digits: digits.padEnd(n, '0'), exp };
  const kept = digits.slice(0, n);
  const rest = digits.slice(n);
  let up = rest[0] > '5' || (rest[0] === '5' && /[1-9]/.test(rest.slice(1)));
  if (!up && rest[0] === '5' && !/[1-9]/.test(rest.slice(1))) up = kept.charCodeAt(n - 1) % 2 === 1;
  if (!up) return { digits: kept, exp };
  const bumped = (BigInt(kept) + 1n).toString();
  if (bumped.length > n) return { digits: bumped.slice(0, n), exp: exp + 1 };
  return { digits: bumped.padStart(n, '0'), exp };
}

const expText = (exp, upper) => `${upper ? 'E' : 'e'}${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;

/** Scientific form of a rounded decimal: one digit, `frac` fraction digits (trailing zeros trimmed unless sharp). */
function scientific(dec, frac, sharp, upper, keep = false) {
  let tail = dec.digits.slice(1, frac + 1).padEnd(frac, '0');
  if (!sharp && !keep) tail = tail.replace(/0+$/, '');
  const dot = tail === '' && !sharp ? '' : '.';
  return `${dec.digits[0]}${dot}${tail}${expText(dec.exp, upper)}`;
}

/** Fixed form of a rounded decimal with `frac` fraction digits (trailing zeros trimmed unless sharp). */
function fixed(dec, frac, sharp, keep = false) {
  const point = dec.exp + 1;
  let whole;
  let tail;
  if (point <= 0) {
    whole = '0';
    tail = '0'.repeat(-point) + dec.digits;
  } else if (point >= dec.digits.length) {
    whole = dec.digits.padEnd(point, '0');
    tail = '';
  } else {
    whole = dec.digits.slice(0, point);
    tail = dec.digits.slice(point);
  }
  tail = tail.slice(0, frac).padEnd(frac, '0');
  if (!sharp && !keep) tail = tail.replace(/0+$/, '');
  return tail === '' && !sharp ? whole : `${whole}.${tail}`;
}

/** %e/%E: precision (default 6) fraction digits, always scientific. */
function formatE(x, state, upper) {
  const prec = state.precPresent ? state.prec : 6;
  return scientific(roundSig(exactDecimal(x), prec + 1), prec, state.sharp, upper, true);
}

/** %f/%F: precision (default 6) fraction digits, always fixed. */
function formatF(x, state) {
  const prec = state.precPresent ? state.prec : 6;
  const dec = exactDecimal(x);
  const sig = Math.max(1, dec.exp + 1 + prec);
  return fixed(roundSig(dec, sig), prec, state.sharp, true);
}

/** %g/%G (and %v): significant digits, scientific outside [1e-4, 10^prec), trailing zeros trimmed unless sharp. */
function formatG(x, state, upper) {
  const exact = exactDecimal(x);
  let dec;
  let prec;
  if (state.badSharp) {
    const shortest = shortestDecimal(x);
    prec = Math.max(6, shortest.digits.length);
    dec = roundSig(shortest, prec);
  } else if (state.precPresent) {
    prec = Math.max(1, state.prec);
    dec = roundSig(exact, prec);
  } else if (state.sharp) {
    prec = 6;
    dec = roundSig(exact, prec);
  } else {
    dec = shortestDecimal(x);
    prec = dec.digits.length;
  }
  const threshold = state.precPresent || state.badSharp ? prec : 6;
  if (dec.digits !== '0' && (dec.exp < -4 || dec.exp >= threshold)) {
    return scientific(dec, Math.max(0, prec - 1), state.sharp, upper);
  }
  if (exact.digits === '0') {
    const p = state.precPresent ? Math.max(1, state.prec) : 6;
    return state.sharp ? fixed({ digits: '0', exp: 0 }, p - 1, true) : '0';
  }
  const frac = Math.max(0, prec - 1 - dec.exp);
  return fixed(dec, frac, state.sharp);
}

/** %b: the exact mantissa as a decimal integer and the binary exponent, `7881299347898368p-51`. */
function formatB(x) {
  const { mantissa, exp } = partsOf(x);
  return `${mantissa}p${exp < 0 ? '-' : '+'}${Math.abs(exp)}`.replace('p+', 'p+');
}

/** %x/%X of a float: hexadecimal mantissa, `0x1.cp+01`; precision is fraction hex digits, rounded half-to-even. */
function formatHex(x, state, upper) {
  const { mantissa, biased } = partsOf(x);
  let lead;
  let fracDigits;
  let binExp;
  if (mantissa === 0n) {
    lead = '0';
    fracDigits = '';
    binExp = 0;
  } else if (biased === 0) {
    // A subnormal is written normalized, as Go's strconv does: 0x1p-1074, not 0x0.000...p-1022.
    const bits = mantissa.toString(2).length;
    const shifted = mantissa << BigInt(53 - bits);
    lead = '1';
    fracDigits = (shifted & ((1n << 52n) - 1n)).toString(16).padStart(13, '0');
    binExp = -1074 + bits - 1;
  } else {
    lead = '1';
    fracDigits = (mantissa & ((1n << 52n) - 1n)).toString(16).padStart(13, '0');
    binExp = biased - 1023;
  }
  const prec = state.precPresent ? state.prec : -1;
  if (prec >= 0) {
    fracDigits = roundHex(lead, fracDigits, prec);
    lead = fracDigits.lead;
    fracDigits = fracDigits.frac;
    if (lead === '2') {
      lead = '1';
      binExp += 1;
    }
  } else {
    fracDigits = fracDigits.replace(/0+$/, '');
    // %#x (not %#X) pads the fraction to at least four digits, without rounding a longer one.
    if (state.sharp && !upper) fracDigits = fracDigits.padEnd(4, '0');
  }
  const dot = fracDigits === '' && !(state.sharp && upper) ? '' : '.';
  const body = `0x${lead}${dot}${fracDigits}p${binExp < 0 ? '-' : '+'}${String(Math.abs(binExp)).padStart(2, '0')}`;
  return upper ? body.toUpperCase() : body;
}

function roundHex(lead, frac, prec) {
  if (frac.length <= prec) return { lead, frac: frac.padEnd(prec, '0') };
  const kept = frac.slice(0, prec);
  const rest = frac.slice(prec);
  let up = rest[0] > '8' || (rest[0] === '8' && /[1-9a-f]/.test(rest.slice(1)));
  if (!up && rest[0] === '8' && !/[1-9a-f]/.test(rest.slice(1))) {
    const last = prec > 0 ? kept[prec - 1] : lead;
    up = parseInt(last, 16) % 2 === 1;
  }
  if (!up) return { lead, frac: kept };
  if (prec === 0) return { lead: (parseInt(lead, 16) + 1).toString(16), frac: '' };
  const all = (BigInt(`0x${lead}${kept}`) + 1n).toString(16);
  const padded = all.padStart(prec + 1, '0');
  return { lead: padded.slice(0, padded.length - prec), frac: padded.slice(padded.length - prec) };
}

/**
 * The unsigned body of a float verb (the caller adds the sign and pads). Null when the verb is
 * not a float verb. `state` is {plus, minus, sharp, space, zero, wid, widPresent, prec, precPresent}.
 */
export function floatBody(x, verb, state) {
  switch (verb) {
    case 'e': return formatE(x, state, false);
    case 'E': return formatE(x, state, true);
    case 'f':
    case 'F': return formatF(x, state);
    case 'g': return formatG(x, state, false);
    case 'G': return formatG(x, state, true);
    case 'v': return formatG(x, { ...state, sharp: false }, false);
    case 'b': return formatB(x).replace('p+', 'p+');
    case 'x': return formatHex(x, state, false);
    case 'X': return formatHex(x, state, true);
    default: return null;
  }
}
