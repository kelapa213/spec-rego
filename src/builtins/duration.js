// L094-duration: time.parse_duration_ns — OPA v1.23.0 extended Go time.ParseDuration:
// a signed sequence of decimal numbers (fraction allowed, ".5s" and "1.s" both parse)
// each followed by a unit ns/us/µs/μs/ms/s/m/h plus OPA extensions d (24h), w (7d),
// y (365d); bare "0" (signed too) is zero, any other unitless number is an error.
// Result is int64 nanoseconds: magnitude capped at 2^63-1 positive, 2^63 negative.
// Fraction contributes trunc(float64(f) * (float64(unit)/scale)) as in Go, so
// "0.9999999999999999999s" rounds up to 1000000000 and "1.5ns" truncates to 1.
// Errors are eval_builtin_error "time.parse_duration_ns: time: ..." with the input
// quoted byte-wise (non-ASCII/control bytes as hex escapes), probed against opa.

import { num } from "../core/number.js";
import { operandOf, builtinError } from "../core/operands.js";
import { defineBuiltin } from "../core/registry.js";

const NAME = "time.parse_duration_ns";
const MAX = 9223372036854775807n;
const MIN_MAG = 9223372036854775808n;
const UNITS = new Map([
  ["ns", 1n], ["us", 1000n], ["µs", 1000n], ["μs", 1000n], ["ms", 1000000n],
  ["s", 1000000000n], ["m", 60000000000n], ["h", 3600000000000n],
  ["d", 86400000000000n], ["w", 604800000000000n], ["y", 31536000000000000n],
]);
const isDigit = (c) => c >= "0" && c <= "9";
const invalid = (orig) => builtinError(NAME, "time: invalid duration " + quoteBytes(orig));

// Byte-wise quoting: printable ASCII as itself, quote and backslash escaped, every
// other UTF-8 byte as a hex escape (probed: tab, µ and é all come out byte-wise).
function quoteBytes(s) {
  let out = "\"";
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    const bytes = cp < 0x80 ? [cp]
      : cp < 0x800 ? [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)]
      : cp < 0x10000 ? [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)]
      : [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
    for (const b of bytes) out += quoteByte(b);
  }
  return out + "\"";
}

function quoteByte(b) {
  if (b === 0x22) return "\\\"";
  if (b === 0x5c) return "\\\\";
  if (b >= 0x20 && b < 0x7f) return String.fromCharCode(b);
  return "\\x" + b.toString(16).padStart(2, "0");
}

// Go leadingFraction: digits past int64 usefulness are dropped without growing
// scale. Returns [fraction, scale, rest, anyDigit].
function leadingFraction(s) {
  let frac = 0n;
  let scale = 1;
  let overflow = false;
  let j = 0;
  while (j < s.length && isDigit(s[j])) {
    if (!overflow) {
      const y = frac * 10n + BigInt(s.charCodeAt(j) - 48);
      if (y > MAX) overflow = true;
      else { frac = y; scale *= 10; }
    }
    j++;
  }
  return [frac, scale, s.slice(j), j > 0];
}

// One "<number><unit>" segment of s: returns [nanoseconds, rest].
function segment(s, orig, limit) {
  if (!isDigit(s[0]) && s[0] !== ".") throw invalid(orig);
  let i = 0;
  let val = 0n;
  while (i < s.length && isDigit(s[i])) {
    val = val * 10n + BigInt(s.charCodeAt(i) - 48);
    if (val > MIN_MAG) throw invalid(orig);
    i++;
  }
  const pre = i > 0;
  s = s.slice(i);
  let frac = 0n;
  let scale = 1;
  let post = false;
  if (s[0] === ".") [frac, scale, s, post] = leadingFraction(s.slice(1));
  if (!pre && !post) throw invalid(orig);
  let k = 0;
  while (k < s.length && !isDigit(s[k]) && s[k] !== ".") k++;
  if (k === 0) throw builtinError(NAME, "time: missing unit in duration " + quoteBytes(orig));
  const u = s.slice(0, k);
  const unit = UNITS.get(u);
  // OPA's d/w/y extension units are single letters: a longer unit starting
  // with one ("1day", "1dd") is an invalid duration, not an unknown unit.
  if (unit === undefined && u.length > 1 && 'dwy'.includes(u[0])) throw invalid(orig);
  if (unit === undefined) {
    throw builtinError(NAME, "time: unknown unit " + quoteBytes(u) + " in duration " + quoteBytes(orig));
  }
  if (val > limit / unit) throw invalid(orig);
  val *= unit;
  if (frac > 0n) val += BigInt(Math.trunc(Number(frac) * (Number(unit) / scale)));
  if (val > limit) throw invalid(orig);
  return [val, s.slice(k)];
}

function parseDurationNs([v]) {
  operandOf(NAME, 1, v, "string");
  let s = v;
  let neg = false;
  if (s[0] === "-" || s[0] === "+") { neg = s[0] === "-"; s = s.slice(1); }
  if (s === "") throw invalid(v);
  if (s === "0") return num(0n);
  const limit = neg ? MIN_MAG : MAX;
  let d = 0n;
  while (s !== "") {
    const [val, rest] = segment(s, v, limit);
    d += val;
    if (d > limit) throw invalid(v);
    s = rest;
  }
  return num(neg ? -d : d);
}

defineBuiltin(NAME, { fn: parseDurationNs });
