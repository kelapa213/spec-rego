// L085-cidr-merge: net.cidr_merge. Its row is in DESIGN.md "Leaves".
// OPA v1.23.0 probed behaviour, all of it reproduced here:
//   - The operand is an array or a set of strings; anything else is eval_builtin_error
//     "operand must be an array", a non-string element "element must be string". Elements are
//     checked and parsed in order (a set in its sorted order), so the first bad element wins.
//   - An element with a prefix is a CIDR (host bits masked off); a bad one is
//     "invalid CIDR address: <x>". A bare IPv4 address (mapped form included) takes its
//     classful default mask (first octet < 128: /8, < 192: /16, else /24) and keeps its host
//     bits in the output when it merges with nothing ("192.0.2.112" alone is
//     "192.0.2.112/24", beside a disjoint entry too; duplicated or merged it is masked).
//     A bare IPv6 address is "IPv6 invalid: needs prefix length".
//   - Intervals live in one 128-bit space with IPv4 as ::ffff:a.b.c.d/96+bits. Overlapping
//     and adjacent intervals of one family merge, each merged interval printing as the minimal
//     CIDR list covering it (a prefix inside the mapped space with bits >= 96 as IPv4 again).
//     Across families only containment acts: "::/0" absorbs IPv4 entries, but the adjacent
//     "::fffe:0:0/96" and "0.0.0.0/0" stay two entries, as probed.
//   - (OPA itself panics on e.g. ["::ffff:0:0/95", "10.0.0.0/8"]; here that pair merges to
//     "::fffe:0:0/95", the interval answer.)

import { builtinError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isSet, setOf } from '../core/value.js';
import { parseCIDR, parseIP } from './cidr.js';
import { formatIP } from './cidr-expand/format.js';

const NAME = 'net.cidr_merge';

// The 16 unified bytes of an address: IPv6 as itself, IPv4 mapped to ::ffff:a.b.c.d.
function unified(bytes) {
  if (bytes.length === 16) return bytes;
  return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...bytes];
}

function toBig(bytes) {
  let value = 0n;
  for (const byte of bytes) value = value * 256n + BigInt(byte);
  return value;
}

function toBytes(value) {
  const bytes = new Array(16).fill(0);
  for (let i = 15; i >= 0; i -= 1) {
    bytes[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  return bytes;
}

// The text of a unified prefix: IPv4 again inside the mapped space, else Go IPv6 form.
function formatPrefix(bytes, bits) {
  const mapped = bytes[10] === 0xff && bytes[11] === 0xff
    && bytes.slice(0, 10).every((byte) => byte === 0);
  if (bits >= 96 && mapped) return `${bytes.slice(12).join('.')}/${bits - 96}`;
  return `${formatIP(bytes)}/${bits}`;
}

// One element as {start, end, display}: its unified interval and how it prints unmerged.
function element(text) {
  if (typeof text !== 'string') throw builtinError(NAME, 'element must be string');
  if (text.includes('/')) {
    const cidr = parseCIDR(text);
    if (cidr === null) throw builtinError(NAME, `invalid CIDR address: ${text}`);
    const bytes = unified(cidr.ip.bytes);
    const bits = cidr.ip.bytes.length === 4 ? cidr.bits + 96 : cidr.bits;
    return interval(bytes, bits, formatPrefix(bytes, bits), cidr.ip.bytes.length);
  }
  const ip = parseIP(text);
  if (ip === null) throw builtinError(NAME, `invalid CIDR address: ${text}`);
  if (ip.bytes.length === 16) throw builtinError(NAME, 'IPv6 invalid: needs prefix length');
  const bits = ip.bytes[0] < 128 ? 8 : ip.bytes[0] < 192 ? 16 : 24;
  return interval(unified(ip.bytes), bits + 96, `${ip.bytes.join('.')}/${bits}`, 4);
}

function interval(bytes, bits, display, family) {
  const size = 1n << BigInt(128 - bits);
  const start = toBig(bytes) - (toBig(bytes) % size);
  return { start, end: start + size - 1n, display, family };
}

// The minimal CIDR texts covering the interval [start, end] exactly.
function decompose(start, end) {
  const out = [];
  let at = start;
  while (at <= end) {
    let size = at === 0n ? 1n << 128n : at & -at;
    while (at + size - 1n > end) size >>= 1n;
    let bits = 128;
    for (let s = size; s > 1n; s >>= 1n) bits -= 1;
    out.push(formatPrefix(toBytes(at), bits));
    at += size;
  }
  return out;
}

// The merged groups of one family's items: overlapping or adjacent intervals as one group.
function groupsOf(items) {
  const sorted = [...items].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const groups = [];
  for (const item of sorted) {
    const group = groups[groups.length - 1];
    if (group !== undefined && item.start <= group.end + 1n) {
      if (item.end > group.end) group.end = item.end;
      group.count += 1;
    } else {
      groups.push({ ...item, count: 1 });
    }
  }
  return groups;
}

function merge(value) {
  if (!isArray(value) && !isSet(value)) throw builtinError(NAME, 'operand must be an array');
  const items = (isArray(value) ? value : value.values()).map(element);
  const v4 = groupsOf(items.filter((item) => item.family === 4));
  const v6 = groupsOf(items.filter((item) => item.family === 16));
  const kept = v4.filter((g) => !v6.some((h) => h.start <= g.start && g.end <= h.end));
  const out = [];
  for (const group of [...kept, ...v6]) {
    if (group.count === 1) out.push(group.display);
    else out.push(...decompose(group.start, group.end));
  }
  return setOf(out);
}

defineBuiltin('net.cidr_merge', { fn: ([value]) => merge(value) });
