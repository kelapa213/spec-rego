// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
// OPA v1.23.0 (Masterminds/semver StrictNewVersion, probed against the binary):
// a version is an optional lowercase "v", then major.minor.patch with no leading
// zeros and each core number at most 9223372036854775807 (int64 max; larger is
// invalid), then an optional "-prerelease" and "+build", each a dot-separated
// list of non-empty [0-9A-Za-z-] identifiers. A purely numeric prerelease
// identifier must not have a leading zero ("0" itself is fine, "0a" is fine);
// build identifiers may. Partial versions ("1", "1.2", "v1.2"), an uppercase
// "V", spaces, "=" and any other character are invalid.
//
// semver.is_valid(x) is true only for a string holding a valid version; every
// other value (number, null, array, ...) is false, strict or not -- it never
// errors. semver.compare(a, b) returns -1, 0 or 1: core numbers numerically,
// then prerelease by SemVer precedence (a version with a prerelease precedes
// the same version without; identifiers compare left to right, numeric ones
// numerically and below alphanumeric ones, alphanumeric ones in ASCII order,
// a shorter list below a longer one it prefixes). Build metadata and the "v"
// prefix are ignored. Both operands are type-checked before either is parsed:
// a non-string is eval_type_error "operand N must be string but got <type>",
// an invalid string is eval_builtin_error "operand N: string <quoted> is not
// a valid SemVer", operand 1 before operand 2. (OPA itself hangs comparing
// numeric prerelease identifiers above int64 max; here they compare correctly
// by length then digits, as every numeric identifier has no leading zero.)

import { builtinError, operandOf } from "../core/operands.js";
import { num } from "../core/number.js";
import { defineBuiltin } from "../core/registry.js";

const VERSION = /^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const INT64_MAX = "9223372036854775807";
const NUMERIC = /^[0-9]+$/;

// The parsed version {core, pre} of `text`, or null when it is not valid.
function parse(text) {
  const m = VERSION.exec(text);
  if (m === null) return null;
  const core = [m[1], m[2], m[3]];
  for (const part of core) {
    if (part.length > INT64_MAX.length) return null;
    if (part.length === INT64_MAX.length && part > INT64_MAX) return null;
  }
  const pre = m[4] === undefined ? null : m[4].split(".");
  if (pre !== null) {
    for (const id of pre) {
      if (id.length > 1 && id[0] === "0" && NUMERIC.test(id)) return null;
    }
  }
  return { core, pre };
}

// -1, 0 or 1 comparing two digit strings with no leading zeros, numerically.
function compareDigits(a, b) {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

// -1, 0 or 1 comparing one prerelease identifier pair.
function compareId(a, b) {
  const an = NUMERIC.test(a);
  const bn = NUMERIC.test(b);
  if (an && bn) return compareDigits(a, b);
  if (an !== bn) return an ? -1 : 1;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

// -1, 0 or 1 comparing the prerelease lists (null: no prerelease, the greater).
function comparePre(a, b) {
  if (a === null || b === null) {
    if (a === b) return 0;
    return a === null ? 1 : -1;
  }
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const c = compareId(a[i], b[i]);
    if (c !== 0) return c;
  }
  if (a.length === b.length) return 0;
  return a.length < b.length ? -1 : 1;
}

// `text` as Go quotes it in the error message (%q): double quotes, escapes.
function quote(text) {
  let out = "\"";
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (ch === "\"" || ch === "\\") out += `\\${ch}`;
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x7f) out += `\\x${code.toString(16).padStart(2, "0")}`;
    else out += ch;
  }
  return `${out}"`;
}

// The parsed operand `pos` of semver.compare, or OPA error invalid-version error.
function operand(pos, text) {
  const parsed = parse(text);
  if (parsed === null) {
    throw builtinError("semver.compare", `operand ${pos}: string ${quote(text)} is not a valid SemVer`);
  }
  return parsed;
}

function isValid(value) {
  return typeof value === "string" && parse(value) !== null;
}

function compare(a, b) {
  operandOf("semver.compare", 1, a, "string");
  operandOf("semver.compare", 2, b, "string");
  const x = operand(1, a);
  const y = operand(2, b);
  for (let i = 0; i < 3; i += 1) {
    const c = compareDigits(x.core[i], y.core[i]);
    if (c !== 0) return num(c);
  }
  return num(comparePre(x.pre, y.pre));
}

defineBuiltin("semver.is_valid", { fn: ([value]) => isValid(value) });
defineBuiltin("semver.compare", { fn: ([a, b]) => compare(a, b) });
