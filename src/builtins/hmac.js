// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512, crypto.hmac.equal, in plain JavaScript. Its row
// is in DESIGN.md 'Leaves'. OPA v1.23.0 (probed): each crypto.hmac.<algorithm> takes (message, key) --
// message first, key second -- both strings, and returns the HMAC of the message bytes under the key
// bytes as lowercase hex; a non-string operand is the usual eval_type_error at its position (a literal
// of the wrong type is the catalogue compile-time rego_type_error, not this leaf). Strings hash as
// their UTF-8 bytes, a lone surrogate as U+FFFD as Go reads it. crypto.hmac.equal(a, b) is plain
// byte equality of the two strings: no hex decoding ('zz' equals 'zz'), case-sensitive ('AB' is not
// 'ab'), different lengths are false, and the empty strings are equal.
//
// md5/sha1/sha256 digests come from L086 digest(); that export has no sha512 (or sha384), so the
// SHA-512 family is written here from FIPS 180-4: 128-byte blocks, a 0x80 byte, zeros, then the bit
// length in 128 bits, 64-bit words held as BigInt. Its constants are computed exactly, not copied and
// not via doubles (a double cannot name a 64-bit fraction): K[i] is the fractional part of the cube
// root of the i-th prime times 2^64, which is the integer cube root of prime * 2^192 taken modulo
// 2^64; the initial states are the same construction with square roots (first 8 primes for sha512,
// primes 9-16 for sha384, whose digest is the first 48 bytes).

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { digest } from './hashes.js';

const MASK = (1n << 64n) - 1n;
const BLOCK = { md5: 64, sha1: 64, sha256: 64, sha384: 128, sha512: 128 };

// The UTF-8 bytes of a string: each code point (a lone surrogate read as U+FFFD, as Go reads it)
// sheds 6-bit continuation bytes from the bottom while what remains is too wide for the leading
// byte that the continuations so far imply (7, 5, 4 or 3 payload bits), then that leading byte --
// its length mask over the remaining bits -- goes in front of them.
function utf8(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    const cont = [];
    let rest = cp;
    while (rest >= [0x80, 0x20, 0x10, 0x08][cont.length]) {
      cont.unshift(0x80 | (rest & 0x3f));
      rest >>= 6;
    }
    bytes.push([0, 0xc0, 0xe0, 0xf0][cont.length] | rest, ...cont);
  }
  return bytes;
}

// The first 80 primes, by trial division against the ones already found.
const PRIMES = [];
for (let n = 2; PRIMES.length < 80; n += 1) {
  if (PRIMES.every((p) => n % p !== 0)) PRIMES.push(n);
}

// floor(n ** (1/k)) for a BigInt n, by Newton iteration from above the root.
function iroot(n, k) {
  const kb = BigInt(k);
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / k));
  for (;;) {
    const y = ((kb - 1n) * x + n / x ** (kb - 1n)) / kb;
    if (y >= x) return x;
    x = y;
  }
}

// The fractional part of prime ** (1/k), times 2^64, floored: the integer k-th root of
// prime * 2^(64k) with its integer part (the bits above bit 63) dropped.
const frac64 = (prime, k) => iroot(BigInt(prime) << BigInt(64 * k), k) & MASK;

const K512 = PRIMES.map((p) => frac64(p, 3));
const H512 = PRIMES.slice(0, 8).map((p) => frac64(p, 2));
const H384 = PRIMES.slice(8, 16).map((p) => frac64(p, 2));

const rotr = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & MASK;
// The big and small sigma mixes of FIPS 180-4: three rotations, or two rotations and a shift.
const sigma = (x, a, b, c) => rotr(x, a) ^ rotr(x, b) ^ rotr(x, c);
const sigmaS = (x, a, b, s) => rotr(x, a) ^ rotr(x, b) ^ (x >> BigInt(s));
const add = (...xs) => xs.reduce((a, x) => (a + x) & MASK, 0n);

// The SHA-512-family digest of `bytes` (an array of byte numbers) from `initial`, `out` bytes long.
function sha512Family(bytes, initial, out) {
  const data = [...bytes, 0x80];
  while (data.length % 128 !== 112) data.push(0);
  const bits = BigInt(bytes.length) * 8n;
  for (let shift = 120; shift >= 0; shift -= 8) data.push(Number((bits >> BigInt(shift)) & 0xffn));
  let state = [...initial];
  for (let off = 0; off < data.length; off += 128) {
    const w = [];
    for (let i = 0; i < 16; i += 1) {
      let word = 0n;
      for (let j = 0; j < 8; j += 1) word = (word << 8n) | BigInt(data[off + i * 8 + j]);
      w.push(word);
    }
    for (let i = 16; i < 80; i += 1) {
      w.push(add(w[i - 16], sigmaS(w[i - 15], 1, 8, 7), w[i - 7], sigmaS(w[i - 2], 19, 61, 6)));
    }
    const v = [...state];
    for (let i = 0; i < 80; i += 1) {
      const t1 = add(v[7], sigma(v[4], 14, 18, 41), (v[4] & v[5]) ^ (~v[4] & v[6] & MASK), K512[i], w[i]);
      const t2 = add(sigma(v[0], 28, 34, 39), (v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]));
      v.pop();
      v.unshift(add(t1, t2));
      v[4] = add(v[4], t1);
    }
    state = state.map((x, i) => add(x, v[i]));
  }
  const all = state.flatMap((word) => Array.from({ length: 8 }, (_, j) => Number((word >> BigInt(56 - 8 * j)) & 0xffn)));
  return new Uint8Array(all.slice(0, out));
}

// The digest of byte array `bytes` under any algorithm this leaf serves.
function digestOf(algorithm, bytes) {
  if (algorithm === 'sha512') return sha512Family(bytes, H512, 64);
  if (algorithm === 'sha384') return sha512Family(bytes, H384, 48);
  return digest(algorithm, bytes);
}

/**
 * hmac(algorithm, key, message): the HMAC (a Uint8Array) of the bytes `message` under `key`.
 * `algorithm` is 'md5', 'sha1', 'sha256', 'sha384' or 'sha512' (sha384 exists for L089-jwt-hs
 * verify_hs384; there is no crypto.hmac.sha384 builtin). `key` and `message` are byte sequences
 * (Uint8Array or plain array of byte numbers), key first -- note the builtins below take
 * (message, key) as strings, the export takes (key, message) as bytes. A key longer than the
 * algorithm block (64 bytes, 128 for sha384/sha512) is hashed first, a shorter key is zero-padded
 * to the block, per RFC 2104. An unknown algorithm is an InternalError, as with digest().
 */
export function hmac(algorithm, key, message) {
  if (!Object.hasOwn(BLOCK, algorithm)) throw new InternalError(`hmac: no algorithm ${algorithm}`);
  const block = BLOCK[algorithm];
  let k = [...key];
  if (k.length > block) k = [...digestOf(algorithm, k)];
  while (k.length < block) k.push(0);
  const inner = k.map((b) => b ^ 0x36).concat([...message]);
  const outer = k.map((b) => b ^ 0x5c).concat([...digestOf(algorithm, inner)]);
  return digestOf(algorithm, outer);
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

// The builtin `crypto.hmac.<algorithm>`: (message, key) strings in, lowercase hex out.
function hmacBuiltin(algorithm) {
  const name = `crypto.hmac.${algorithm}`;
  return ([message, key]) => {
    const text = operandOf(name, 1, message, 'string');
    const secret = operandOf(name, 2, key, 'string');
    return hex(hmac(algorithm, utf8(secret), utf8(text)));
  };
}

for (const algorithm of ['md5', 'sha1', 'sha256', 'sha512']) {
  defineBuiltin(`crypto.hmac.${algorithm}`, { fn: hmacBuiltin(algorithm) });
}

// crypto.hmac.equal: byte equality of the two strings, length included; no hex decoding.
defineBuiltin('crypto.hmac.equal', {
  fn: ([left, right]) => {
    const a = utf8(operandOf('crypto.hmac.equal', 1, left, 'string'));
    const b = utf8(operandOf('crypto.hmac.equal', 2, right, 'string'));
    let diff = a.length ^ b.length;
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) diff |= a[i] ^ b[i];
    return diff === 0;
  },
});
