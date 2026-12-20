// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects. Its row is in DESIGN.md "Leaves".
// Go's net.ParseCIDR / net.ParseIP as OPA v1.23.0 uses them (probed against the binary):
//   - IPv4: four decimal octets, no leading zero ("010.0.0.0" invalid, "0" fine), each <= 255.
//   - IPv6: hex groups of 1-4 digits, at most one "::" (which must stand for at least one group),
//     an embedded dotted IPv4 only as the last 32 bits, no zone ("fe80::1%eth0" is not an IP here).
//   - CIDR: "<ip>/<ones>", ones decimal digits only (leading zeros fine, no sign, no spaces),
//     0..32 for IPv4 and 0..128 for IPv6; host bits may be set and are masked off.
//   - An IPv4-mapped IPv6 address ("::ffff:10.1.2.3") is an IPv4 address, and a mapped CIDR with
//     ones >= 96 is the IPv4 prefix ones-96 ("::ffff:10.0.0.0/104" is 10.0.0.0/8, "::ffff:0:0/96"
//     is 0.0.0.0/0). A mapped CIDR with ones < 96 stays IPv6, its masked network no longer mapped
//     ("::ffff:10.0.0.0/95" is ::fffe:0:0/95), so it contains/intersects no IPv4 network or address,
//     and "::/0" contains no mapped address. Cross-family contains/intersects are false, never errors.
//   - net.cidr_contains(a, b): a must be a CIDR; b may be a bare IP or a CIDR. A bad a is
//     eval_builtin_error "invalid CIDR address: <a>"; a bad b (neither IP nor CIDR) is
//     "not a valid textual representation of an IP address or CIDR: <b>".
//   - net.cidr_intersects(a, b): both must be CIDRs (a bare IP is "invalid CIDR address: <x>").
//   - Operand order: a is type-checked, then parsed, then b is type-checked, then parsed. A
//     non-string operand is eval_type_error "operand 1 must be string but got <type>" -- for
//     operand 2 as well (OPA's own message, probed). net.cidr_is_valid never errors: a non-string
//     or a string that is not a CIDR is false.
//
// Export contract for L083-cidr-matches and G06 (L084/L085), both returning null on bad input
// (including a non-string) and never throwing:
//   parseIP(text)   -> {bytes} | null
//   parseCIDR(text) -> {ip: {bytes}, bits} | null
// `bytes` is a fresh array of numbers 0..255, length 4 for IPv4 (dotted or mapped form) and 16
// for other IPv6; the length is the family. In parseCIDR, `ip.bytes` is the masked network
// address (host bits zero) and `bits` is the prefix length in that family: 0..32 when bytes has
// length 4 (a mapped CIDR with ones >= 96 is already converted, bits = ones - 96), 0..128 when
// length 16. So a prefix is bytes[0..bits) and expand/merge/matches need no further conversion.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// The 4 bytes of a dotted IPv4 text (Go's parseIPv4), or null.
function parseIPv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    if (part.length === 0 || (part.length > 1 && part[0] === '0')) return null;
    let value = 0;
    for (const ch of part) {
      if (ch < '0' || ch > '9') return null;
      value = value * 10 + (ch.charCodeAt(0) - 48);
      if (value > 255) return null;
    }
    bytes.push(value);
  }
  return bytes;
}

// One hex group at `pos`: [value, nextPos], or null (Go's xtoi plus the 16-bit cap).
function hexGroup(text, pos) {
  let value = 0;
  let i = pos;
  while (i < text.length) {
    const ch = text[i];
    let digit;
    if (ch >= '0' && ch <= '9') digit = ch.charCodeAt(0) - 48;
    else if (ch >= 'a' && ch <= 'f') digit = ch.charCodeAt(0) - 87;
    else if (ch >= 'A' && ch <= 'F') digit = ch.charCodeAt(0) - 55;
    else break;
    value = value * 16 + digit;
    if (value > 0xffff) return null;
    i += 1;
  }
  return i === pos ? null : [value, i];
}

// Copy an embedded dotted IPv4 at `start` into bytes[i..i+4); false when Go refuses it there.
function embeddedV4(text, start, bytes, i, ellipsis) {
  if ((ellipsis < 0 && i !== 12) || i + 4 > 16) return false;
  const v4 = parseIPv4(text.slice(start));
  if (v4 === null) return false;
  for (let j = 0; j < 4; j += 1) bytes[i + j] = v4[j];
  return true;
}

// Finish an IPv6 parse: expand the "::" gap, or null when the group count is wrong.
function finishIPv6(bytes, i, ellipsis) {
  if (i === 16) return ellipsis < 0 ? bytes : null;
  if (ellipsis < 0) return null;
  const shift = 16 - i;
  for (let j = i - 1; j >= ellipsis; j -= 1) bytes[j + shift] = bytes[j];
  for (let j = ellipsis + shift - 1; j >= ellipsis; j -= 1) bytes[j] = 0;
  return bytes;
}

// The 16 bytes of an IPv6 text (Go's parseIPv6), or null. No zone is accepted.
function parseIPv6(text) {
  const bytes = new Array(16).fill(0);
  let ellipsis = -1;
  let pos = 0;
  let i = 0;
  if (text[0] === ':') {
    if (text[1] !== ':') return null;
    ellipsis = 0;
    pos = 2;
    if (pos === text.length) return bytes;
  }
  while (i < 16) {
    const start = pos;
    const group = hexGroup(text, pos);
    if (group === null) return null;
    pos = group[1];
    if (text[pos] === '.') {
      if (!embeddedV4(text, start, bytes, i, ellipsis)) return null;
      i += 4;
      pos = text.length;
      break;
    }
    bytes[i] = group[0] >> 8;
    bytes[i + 1] = group[0] & 0xff;
    i += 2;
    if (pos >= text.length) break;
    if (text[pos] !== ':' || pos + 1 >= text.length) return null;
    if (text[pos + 1] === ':') {
      if (ellipsis >= 0) return null;
      ellipsis = i;
      pos += 2;
      if (pos >= text.length) break;
    } else {
      pos += 1;
    }
  }
  if (pos < text.length) return null;
  return finishIPv6(bytes, i, ellipsis);
}

// Whether 16 bytes are an IPv4-mapped address (::ffff:a.b.c.d).
function isMapped(bytes) {
  if (bytes.length !== 16 || bytes[10] !== 0xff || bytes[11] !== 0xff) return false;
  for (let i = 0; i < 10; i += 1) if (bytes[i] !== 0) return false;
  return true;
}

/** The address of the IP `text` as {bytes} (see the export contract above), or null. */
export function parseIP(text) {
  if (typeof text !== 'string') return null;
  let bytes = null;
  for (const ch of text) {
    if (ch === '.') { bytes = parseIPv4(text); break; }
    if (ch === ':') { bytes = parseIPv6(text); break; }
  }
  if (bytes === null) return null;
  return { bytes: isMapped(bytes) ? bytes.slice(12) : bytes };
}

// The prefix length of a CIDR mask text (decimal digits, leading zeros fine), or null.
function maskBits(text, max) {
  if (text.length === 0) return null;
  let value = 0;
  for (const ch of text) {
    if (ch < '0' || ch > '9') return null;
    value = value * 10 + (ch.charCodeAt(0) - 48);
    if (value > max) return null;
  }
  return value;
}

/** The {ip, bits} prefix of the CIDR `text` (see the export contract above), or null. */
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = text.slice(0, slash);
  let bytes = parseIPv4(addr);
  const max = bytes === null ? 128 : 32;
  if (bytes === null) bytes = parseIPv6(addr);
  if (bytes === null) return null;
  let bits = maskBits(text.slice(slash + 1), max);
  if (bits === null) return null;
  bytes = bytes.map((byte, i) => {
    const keep = bits - i * 8;
    if (keep >= 8) return byte;
    if (keep <= 0) return 0;
    return byte & (0xff << (8 - keep));
  });
  if (bits >= 96 && isMapped(bytes)) {
    bytes = bytes.slice(12);
    bits -= 96;
  }
  return { ip: { bytes }, bits };
}

// Whether `a` and `b` (same length) agree on their first `bits` bits.
function prefixEqual(a, b, bits) {
  const whole = Math.floor(bits / 8);
  for (let i = 0; i < whole; i += 1) if (a[i] !== b[i]) return false;
  const rest = bits % 8;
  if (rest === 0) return true;
  const mask = 0xff << (8 - rest);
  return (a[whole] & mask) === (b[whole] & mask);
}

// Operand a of a two-operand builtin: type-checked, then parsed as a CIDR.
function cidrOperand(name, value) {
  operandOf(name, 1, value, 'string');
  const cidr = parseCIDR(value);
  if (cidr === null) throw builtinError(name, `invalid CIDR address: ${value}`);
  return cidr;
}

function contains(a, b) {
  const name = 'net.cidr_contains';
  const net = cidrOperand(name, a);
  operandOf(name, 1, b, 'string');
  const ip = parseIP(b);
  if (ip !== null) {
    return ip.bytes.length === net.ip.bytes.length && prefixEqual(net.ip.bytes, ip.bytes, net.bits);
  }
  const other = parseCIDR(b);
  if (other === null) {
    throw builtinError(name, `not a valid textual representation of an IP address or CIDR: ${b}`);
  }
  return other.ip.bytes.length === net.ip.bytes.length && net.bits <= other.bits
    && prefixEqual(net.ip.bytes, other.ip.bytes, net.bits);
}

function intersects(a, b) {
  const name = 'net.cidr_intersects';
  const net = cidrOperand(name, a);
  operandOf(name, 1, b, 'string');
  const other = parseCIDR(b);
  if (other === null) throw builtinError(name, `invalid CIDR address: ${b}`);
  return other.ip.bytes.length === net.ip.bytes.length
    && prefixEqual(net.ip.bytes, other.ip.bytes, Math.min(net.bits, other.bits));
}

defineBuiltin('net.cidr_is_valid', { fn: ([value]) => typeof value === 'string' && parseCIDR(value) !== null });
defineBuiltin('net.cidr_contains', { fn: ([a, b]) => contains(a, b) });
defineBuiltin('net.cidr_intersects', { fn: ([a, b]) => intersects(a, b) });
