// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
// OPA v1.23.0: each takes one string, hashes its UTF-8 bytes (a lone surrogate, which no value this tree
// holds, would read as U+FFFD as Go reads it), and returns the digest as lowercase hex. A non-string
// operand is the usual eval_type_error (probed dynamically through input; a literal of the wrong type is
// the catalogue's compile-time rego_type_error, not this leaf's). The three hashes are written out here
// from their definitions (RFC 1321, FIPS 180-4): 64-byte blocks, a 0x80 byte, zeros, then the bit length
// in 64 bits -- little-endian for MD5, big-endian for the SHAs. The constant tables are computed, not
// copied: MD5's K[i] is floor(abs(sin(i + 1)) * 2^32), SHA-256's K and initial H are the fractional parts
// of the cube roots of the first 64 primes and the square roots of the first 8, each times 2^32. Every
// such value sits at least 0.005 away from an integer boundary (checked), far beyond double rounding, so
// the computed tables are the standard ones exactly.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const add = (...xs) => xs.reduce((a, x) => (a + x) >>> 0, 0);
const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

// The first 64 primes, by trial division against the ones already found.
const PRIMES = [];
for (let n = 2; PRIMES.length < 64; n += 1) {
  if (PRIMES.every((p) => n % p !== 0)) PRIMES.push(n);
}
const frac32 = (x) => Math.floor((x - Math.floor(x)) * 2 ** 32) >>> 0;

// The UTF-8 bytes of `s`, a lone surrogate as U+FFFD: one to four bytes per code point, the
// leading byte carrying the high bits under its length mask, then 6-bit continuation bytes.
function utf8(s) {
  const bytes = [];
  for (const ch of s) {
    const raw = ch.codePointAt(0);
    const cp = raw >= 0xd800 && raw <= 0xdfff ? 0xfffd : raw;
    if (cp < 0x80) { bytes.push(cp); continue; }
    const width = cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    const leadMask = [0, 0, 0xc0, 0xe0, 0xf0][width];
    const seq = [leadMask | (cp >> (6 * width - 6))];
    for (let shift = 6 * width - 12; shift >= 0; shift -= 6) seq.push(0x80 | ((cp >> shift) & 63));
    bytes.push(...seq);
  }
  return bytes;
}

// One 32-bit word as four bytes, in the hash's byte order.
function wordBytes(w, little) {
  const b = [(w >>> 24) & 0xff, (w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff];
  return little ? b.reverse() : b;
}

// `bytes` padded to a multiple of 64: 0x80, zeros to 56 mod 64, then the 64-bit bit length, in the
// hash's byte order (`little` for MD5, big-endian otherwise).
function padded(bytes, little) {
  const out = [...bytes, 0x80];
  while (out.length % 64 !== 56) out.push(0);
  const lo = (bytes.length << 3) >>> 0;
  const hi = Math.floor(bytes.length / 2 ** 29);
  for (const w of little ? [lo, hi] : [hi, lo]) out.push(...wordBytes(w, little));
  return out;
}

// The sixteen 32-bit words of the block of `data` at `off`, in the hash's byte order.
function blockWords(data, off, little) {
  const words = [];
  for (let i = 0; i < 16; i += 1) {
    const b = data.slice(off + i * 4, off + i * 4 + 4);
    if (little) b.reverse();
    words.push(((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0);
  }
  return words;
}

// The state words as bytes, in the hash's byte order.
const stateBytes = (state, little) => new Uint8Array(state.flatMap((w) => wordBytes(w, little)));

const INIT = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

// One MD5 round step's [f, message index] for step `i` over state [a, b, c, d].
function md5Step(i, [, b, c, d]) {
  if (i < 16) return [(b & c) | (~b & d), i];
  if (i < 32) return [(d & b) | (~d & c), (5 * i + 1) % 16];
  if (i < 48) return [b ^ c ^ d, (3 * i + 5) % 16];
  return [c ^ (b | ~d), (7 * i) % 16];
}

function md5(bytes) {
  const data = padded(bytes, true);
  let state = [...INIT];
  for (let off = 0; off < data.length; off += 64) {
    const m = blockWords(data, off, true);
    let [a, b, c, d] = state;
    for (let i = 0; i < 64; i += 1) {
      const [f, g] = md5Step(i, [a, b, c, d]);
      const sum = add(a, f, MD5_K[i], m[g]);
      [a, b, c, d] = [d, add(b, rotl(sum, MD5_S[(i >> 4) * 4 + (i % 4)])), b, c];
    }
    state = state.map((w, i) => add(w, [a, b, c, d][i]));
  }
  return stateBytes(state, true);
}

function sha1(bytes) {
  const data = padded(bytes, false);
  let state = [...INIT, 0xc3d2e1f0];
  for (let off = 0; off < data.length; off += 64) {
    const w = blockWords(data, off, false);
    for (let i = 16; i < 80; i += 1) w.push(rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1));
    let [a, b, c, d, e] = state;
    for (let i = 0; i < 80; i += 1) {
      const f = i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      [a, b, c, d, e] = [add(rotl(a, 5), f, e, k, w[i]), a, rotl(b, 30), c, d];
    }
    state = state.map((x, i) => add(x, [a, b, c, d, e][i]));
  }
  return stateBytes(state, false);
}

const SHA256_K = PRIMES.map((p) => frac32(Math.cbrt(p)));

function sha256(bytes) {
  const data = padded(bytes, false);
  let state = PRIMES.slice(0, 8).map((p) => frac32(Math.sqrt(p)));
  for (let off = 0; off < data.length; off += 64) {
    const w = blockWords(data, off, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w.push(add(w[i - 16], s0, w[i - 7], s1));
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i += 1) {
      const t1 = add(h, rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25), (e & f) ^ (~e & g), SHA256_K[i], w[i]);
      const t2 = add(rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22), (a & b) ^ (a & c) ^ (b & c));
      [a, b, c, d, e, f, g, h] = [add(t1, t2), a, b, c, add(d, t1), e, f, g];
    }
    state = state.map((x, i) => add(x, [a, b, c, d, e, f, g, h][i]));
  }
  return stateBytes(state, false);
}

/** digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` under md5, sha1 or sha256. */
export function digest(algorithm, bytes) {
  if (algorithm === 'md5') return md5(bytes);
  if (algorithm === 'sha1') return sha1(bytes);
  if (algorithm === 'sha256') return sha256(bytes);
  throw new InternalError(`digest: no algorithm ${algorithm}`);
}

// The builtin `crypto.<algorithm>`: the lowercase hex of the string operand's UTF-8 digest.
function hashBuiltin(algorithm) {
  return ([value]) => {
    const text = operandOf(`crypto.${algorithm}`, 1, value, 'string');
    return [...digest(algorithm, utf8(text))].map((b) => b.toString(16).padStart(2, '0')).join('');
  };
}

defineBuiltin('crypto.md5', { fn: hashBuiltin('md5') });
defineBuiltin('crypto.sha1', { fn: hashBuiltin('sha1') });
defineBuiltin('crypto.sha256', { fn: hashBuiltin('sha256') });
