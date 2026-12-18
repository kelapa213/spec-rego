// L083-cidr-matches: net.cidr_contains_matches. Its row is in DESIGN.md "Leaves".
// Probed against OPA v1.23.0 (the oracle wins over DESIGN.md):
//   - Each operand is a string, an array, a set or an object (any other top-level value, reachable
//     only at runtime, is an empty collection). Its entries are (key, element) pairs: a string is
//     its own key and element, an array element is keyed by its index, a set element by itself,
//     an object value by its key (any value, not only a string). Sets and objects iterate in
//     compare() order, as everywhere here.
//   - An element is a string or a non-empty array whose first item is the string (a tuple; the
//     rest is ignored). The result is the set of [cidrKey, matchKey] pairs whose CIDR contains
//     the match, the match being a bare IP or a CIDR no broader than the containing one, in the
//     same family (parseIP/parseCIDR of L082 already fold IPv4-mapped forms, so cross-family
//     pairs simply never match). Keys are the original values, never normalised strings.
//   - Errors, in OPA`s exact order. Collecting an operand stops at its first element that is
//     neither a string nor a non-empty array ("operand <pos>: element must be string or
//     non-empty array", eval_builtin_error) and keeps the entries before it. No CIDR entries at
//     all: that error if there is one, else the empty set, and operand 2 is never looked at.
//     Otherwise the collected pairs are tried CIDR by CIDR, match by match; trying a pair checks
//     the CIDR first (a tuple whose first item is not a string is eval_type_error "operand 1
//     must be string but got <type>" on either side, OPA`s own wording; a bad CIDR is
//     "invalid CIDR address: <text>"), then the match ("not a valid textual representation of
//     an IP address or CIDR: <text>"). Only after every collected pair has been tried do the
//     deferred collection errors surface, operand 2`s before operand 1`s -- so a bad match
//     against an early CIDR beats a malformed later CIDR element, and a malformed element
//     behind an empty other side still errors while a bad CIDR text there does not.

import { num } from "../core/number.js";
import { builtinError, operandOf } from "../core/operands.js";
import { defineBuiltin } from "../core/registry.js";
import { arrayOf, isArray, isObject, isSet, setOf } from "../core/value.js";
import { parseCIDR, parseIP } from "./cidr.js";

const NAME = "net.cidr_contains_matches";

// The (key, element) entries of one operand in iteration order, plus its deferred collection
// error (null when every element is a string or a non-empty array).
function collect(pos, value) {
  const entries = [];
  const bad = () => builtinError(NAME, `operand ${pos}: element must be string or non-empty array`);
  const push = (key, elem) => {
    if (typeof elem !== "string" && !(isArray(elem) && elem.length > 0)) return false;
    entries.push({ key, elem, parsed: undefined });
    return true;
  };
  if (typeof value === "string") push(value, value);
  else if (isArray(value)) {
    for (let i = 0; i < value.length; i += 1) if (!push(num(i), value[i])) return { entries, error: bad() };
  } else if (isSet(value)) {
    for (const elem of value.values()) if (!push(elem, elem)) return { entries, error: bad() };
  } else if (isObject(value)) {
    for (const [key, elem] of value.entries()) if (!push(key, elem)) return { entries, error: bad() };
  }
  return { entries, error: null };
}

// The string an entry stands for: itself, or a tuple`s first item (type-checked as operand 1).
function textOf(entry) {
  return typeof entry.elem === "string" ? entry.elem : operandOf(NAME, 1, entry.elem[0], "string");
}

// The entry`s parsed CIDR (cached: a text that parsed once parses the same for every match).
function netOf(entry) {
  if (entry.parsed === undefined) {
    const text = textOf(entry);
    entry.parsed = parseCIDR(text);
    if (entry.parsed === null) throw builtinError(NAME, `invalid CIDR address: ${text}`);
  }
  return entry.parsed;
}

// The entry`s parsed match as a prefix: a bare IP is the full-length prefix of its family.
function targetOf(entry) {
  if (entry.parsed === undefined) {
    const text = textOf(entry);
    const ip = parseIP(text);
    if (ip !== null) entry.parsed = { ip, bits: ip.bytes.length * 8 };
    else entry.parsed = parseCIDR(text);
    if (entry.parsed === null) {
      throw builtinError(NAME, `not a valid textual representation of an IP address or CIDR: ${text}`);
    }
  }
  return entry.parsed;
}

// Whether prefix `net` contains prefix `target` (same family, no broader, agreeing on net.bits).
function contains(net, target) {
  if (net.ip.bytes.length !== target.ip.bytes.length || net.bits > target.bits) return false;
  for (let bit = 0; bit < net.bits; bit += 1) {
    const mask = 0x80 >> (bit % 8);
    if ((net.ip.bytes[Math.floor(bit / 8)] & mask) !== (target.ip.bytes[Math.floor(bit / 8)] & mask)) return false;
  }
  return true;
}

function matches(a, b) {
  const cidrs = collect(1, a);
  if (cidrs.entries.length === 0) {
    if (cidrs.error !== null) throw cidrs.error;
    return setOf();
  }
  const targets = collect(2, b);
  const pairs = [];
  for (const cidr of cidrs.entries) {
    for (const target of targets.entries) {
      if (contains(netOf(cidr), targetOf(target))) pairs.push(arrayOf([cidr.key, target.key]));
    }
  }
  if (targets.error !== null) throw targets.error;
  if (cidrs.error !== null) throw cidrs.error;
  return setOf(pairs);
}

defineBuiltin(NAME, { fn: ([a, b]) => matches(a, b) });
