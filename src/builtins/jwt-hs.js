// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384, .verify_hs512. Its row is in
// DESIGN.md "Leaves". OPA v1.23.0, probed against the pinned binary; the order of
// its checks is the semantics, and it is much narrower than io.jwt.decode:
//
// - Both operands are checked as strings first (token operand 1, secret operand 2),
//   before the token is looked at: a malformed token with a non-string secret is
//   the operand 2 eval_type_error, not the token refusal.
// - The token splits on ".": one section is "encoded JWT had no period
//   separators", any other count but three is "encoded JWT must have 3 sections,
//   found N". Nothing else about the first two sections is ever read: the header
//   and payload are not decoded, not parsed as JSON, and the "alg" header is
//   ignored outright. A token whose header says "none" or "RS256" (or is not
//   JSON, or not base64 at all) verifies true when the HMAC of the raw
//   "header.payload" text under the secret matches the signature; "typ", "cty"
//   and "enc" are likewise irrelevant here (no JWE refusal, no nesting).
// - Only the signature section is decoded, as OPA base64url (L070): a section
//   ending in "=" is taken as it stands, a byte length of 1 mod 4 without that
//   is "illegal base64url string: <text>", any other unpadded section is padded
//   to a multiple of 4 first. Inside, Go padded decoding: "\r"/"\n" skipped
//   anywhere, a padded quantum last but newlines, CorruptInputError indices
//   exactly as L070 documents -- but the refusal carries no section label:
//   "io.jwt.verify_hs256: illegal base64 data at input byte N". The L070 export
//   base64UrlDecode returns null without that index, so the decode is written
//   here; the HMAC itself is L087's hmac() export.
// - The expected signature is HMAC-SHA-256/384/512 of the UTF-8 bytes of the
//   first two sections joined by "." (exactly as they stand, padding and
//   whitespace included) under the UTF-8 bytes of the secret. Equal bytes
//   (length included) are true; anything else -- wrong secret, empty, short or
//   long signature -- is false, never an error. Every refusal above is
//   eval_builtin_error (undefined when not strict).

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { hmac } from './hmac.js';

// Sextet value of a signature byte, -1 outside the URL alphabet.
function sextet(b) {
  if (b >= 0x41 && b <= 0x5a) return b - 0x41;
  if (b >= 0x61 && b <= 0x7a) return b - 0x61 + 26;
  if (b >= 0x30 && b <= 0x39) return b - 0x30 + 52;
  if (b === 0x2d) return 62;
  return b === 0x5f ? 63 : -1;
}

/** UTF-8 bytes of `text` by code unit; a lone surrogate reads as U+FFFD (Go). */
function utf8(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    let cp = text.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < text.length) {
      const lo = text.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
        i += 1;
      }
    }
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    const marks = cp < 0x80 ? [0] : cp < 0x800 ? [0xc0, 0x80] : cp < 0x10000 ? [0xe0, 0x80, 0x80] : [0xf0, 0x80, 0x80, 0x80];
    for (let k = marks.length - 1; k > 0; k -= 1) {
      marks[k] |= cp & 0x3f;
      cp >>= 6;
    }
    marks[0] |= cp;
    bytes.push(...marks);
  }
  return bytes;
}

/**
 * Signature bytes of section `text` under `name`, scanned byte by byte over the
 * (possibly re-padded) section: `acc`/`held` are the current quantum's bits and
 * sextet count, `closed` marks a padded quantum after which only newlines may
 * come. A pad byte closes the quantum: held 3 at once, held 2 only with a
 * second pad byte (newlines between allowed), held under 2 corrupt at the pad.
 */
function signatureBytes(name, text) {
  const raw = utf8(text);
  const fail = (at) => {
    throw builtinError(name, `illegal base64 data at input byte ${at}`);
  };
  if (raw[raw.length - 1] !== 0x3d && raw.length % 4 === 1) {
    throw builtinError(name, `illegal base64url string: ${text.toWellFormed()}`);
  }
  const bytes = raw[raw.length - 1] === 0x3d ? raw : [...raw, 0x3d, 0x3d, 0x3d].slice(0, raw.length + ((4 - (raw.length % 4)) % 4));
  const out = [];
  let acc = 0;
  let held = 0;
  let closed = false;
  let wantPad = false;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b === 0x0d || b === 0x0a) continue;
    if (closed) fail(i);
    if (wantPad) {
      if (b !== 0x3d) fail(i - 1);
      wantPad = false;
      closed = true;
      continue;
    }
    if (b === 0x3d) {
      if (held < 2) fail(i);
      out.push((acc >> (held === 2 ? 4 : 10)) & 0xff);
      if (held === 3) out.push((acc >> 2) & 0xff);
      if (held === 2) wantPad = true;
      else closed = true;
      held = 0;
      acc = 0;
      continue;
    }
    const v = sextet(b);
    if (v < 0) fail(i);
    acc = (acc << 6) | v;
    held += 1;
    if (held === 4) {
      out.push((acc >> 16) & 0xff, (acc >> 8) & 0xff, acc & 0xff);
      held = 0;
      acc = 0;
    }
  }
  if (wantPad) fail(bytes.length);
  if (held !== 0) fail(bytes.length - held);
  return out;
}

/** io.jwt.verify_hs* of `token` under `secret` (both already strings). */
function verify(name, algorithm, token, secret) {
  const sections = token.split('.');
  if (sections.length === 1) throw builtinError(name, 'encoded JWT had no period separators');
  if (sections.length !== 3) {
    throw builtinError(name, `encoded JWT must have 3 sections, found ${sections.length}`);
  }
  const signature = signatureBytes(name, sections[2]);
  const expected = hmac(algorithm, utf8(secret), utf8(`${sections[0]}.${sections[1]}`));
  let diff = signature.length ^ expected.length;
  for (let i = 0; i < Math.min(signature.length, expected.length); i += 1) {
    diff |= signature[i] ^ expected[i];
  }
  return diff === 0;
}

for (const bits of ['256', '384', '512']) {
  const name = `io.jwt.verify_hs${bits}`;
  defineBuiltin(name, {
    fn: ([token, secret]) =>
      verify(name, `sha${bits}`, operandOf(name, 1, token, 'string'), operandOf(name, 2, secret, 'string')),
  });
}
