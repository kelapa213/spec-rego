// L072-uri: netip.ParseAddr as bracketed hosts meet it, with Go's error wording.

import { UriError, isHex, quoteBytes } from './bytes.js';

// A netip parse failure: Go's message and the suffix it points at, if any.
function addrFail(message, at) {
  const err = new UriError(at === undefined ? message : `${message} (at ${quoteBytes(at)})`);
  err.addr = true;
  throw err;
}

// netip's parseIPv4 over byte string `s`; returns nothing, or addrFail.
function parseIPv4(s) {
  let pos = 0;
  let val = 0;
  let digits = 0;
  let leadZero = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c >= '0' && c <= '9') {
      if (pos >= 4) addrFail('IPv4 address too long');
      if (digits === 1 && leadZero) addrFail('IPv4 field has octet with leading zero');
      if (digits === 0) leadZero = c === '0';
      val = val * 10 + (c.charCodeAt(0) - 48);
      if (val > 255) addrFail('IPv4 field has value >255');
      digits += 1;
    } else if (c === '.') {
      if (digits === 0 || i === s.length - 1) addrFail('IPv4 field must have at least one digit', s.slice(i));
      pos += 1;
      val = 0;
      digits = 0;
    } else addrFail('unexpected character', s.slice(i));
  }
  if (pos < 3) addrFail('IPv4 address too short');
}

// One hex field of an IPv6 address at the head of `s`: [digits, rest], where
// rest starts at the '.' of an embedded IPv4, a ':', or the end.
function hexField(s) {
  let off = 0;
  while (off < s.length && isHex(s[off])) {
    if (off >= 4) addrFail('each group must have 4 or less digits', s);
    off += 1;
  }
  if (off === 0) addrFail('each colon-separated field must have at least one digit', s);
  return off;
}

// netip's parseIPv6 over byte string `s` (zone already split by the caller
// when it checks emptiness; here the '%zone' is cut and refused if empty).
function parseIPv6(s0) {
  let s = s0;
  const pct = s.indexOf('%');
  if (pct >= 0) {
    if (pct === s.length - 1) addrFail('zone must be a non-empty string');
    s = s.slice(0, pct);
  }
  let ellipsis = -1;
  if (s.startsWith('::')) {
    ellipsis = 0;
    s = s.slice(2);
    if (s === '') return;
  }
  let i = 0;
  while (i < 16) {
    const off = hexField(s);
    if (s[off] === '.') {
      if ((ellipsis < 0 && i !== 12) || i + 4 > 16) {
        addrFail('embedded IPv4 address must replace the final 2 fields of the address', s);
      }
      parseIPv4(s);
      i += 4;
      s = '';
      break;
    }
    i += 2;
    s = s.slice(off);
    if (s === '') break;
    if (s[0] !== ':') addrFail('unexpected character, want colon', s);
    if (s.length === 1) addrFail('colon must be followed by more characters', s);
    s = s.slice(1);
    if (s[0] === ':') {
      if (ellipsis >= 0) addrFail('multiple :: in address', s);
      ellipsis = i;
      s = s.slice(1);
      if (s === '') break;
    }
  }
  if (s !== '') addrFail('trailing garbage after address', s);
  if (ellipsis < 0) {
    if (i !== 16) addrFail('address string too short');
  } else if (i === 16) addrFail('the :: must expand to at least one field of zeros');
}

// netip.ParseAddr over byte string `s`: true when it is an IPv4 address.
export function parseAddr(s) {
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '.') {
      parseIPv4(s);
      return true;
    }
    if (s[i] === ':') {
      parseIPv6(s);
      return false;
    }
    if (s[i] === '%') addrFail('missing IPv6 address');
  }
  return addrFail('unable to parse IP');
}

