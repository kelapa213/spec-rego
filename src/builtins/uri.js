// L072-uri: uri.parse, uri.is_valid (Go's net/url, as OPA v1.23.0 exposes it).
// Probed against the pinned binary; the shape is Go's url.Parse with OPA's
// projection of it:
//
// - The fragment is cut at the first '#' before anything else: control bytes
//   are refused only before it, a failure before it quotes the URL without the
//   fragment, a bad fragment escape quotes the whole URL. The query is cut at
//   the first '?' and never validated. A scheme is [A-Za-z][A-Za-z0-9+.-]*
//   before a ':' (lower-cased in the output); a ':' starting the string is
//   "missing protocol scheme", a ':' in the first segment of a schemeless
//   non-slash path is "first path segment in URL cannot contain colon".
// - With a scheme and a rest not starting '/', the rest is opaque and dropped
//   (mailto:, urn:). An authority follows '//' unless the string is schemeless
//   and starts '///' (then it is all path). Userinfo (up to the last '@') and
//   the opaque part never reach the output, but userinfo is still validated:
//   the host is parsed first, then userinfo's characters, then its escapes.
// - The output object holds only the non-empty fields of scheme, hostname,
//   port, path, raw_path, raw_query and fragment. raw_path is Go's RawPath
//   when the raw path is not the default escaping of the decoded path, else
//   the decoded path itself (so %2F stays, %20 becomes a space). hostname is
//   Go's Hostname() (port and brackets stripped, escapes decoded), port is
//   Port() (present even with an empty hostname, http://:80).
// - Hosts: a '[' anywhere but a single leading one is "invalid IP-literal";
//   a bracketed host needs its ']', a valid optional port, and its inside
//   (zone after %25 unescaped by the zone rules) must parse as a netip
//   address that is not IPv4, with netip's own error wording. A reg-name
//   host splits its port at the first ':'; escapes decode only %25 and bytes
//   >= 0x80; space and \ ^ ` { | } are "invalid character ... in host name",
//   reported in scan order against bad escapes.
// - Percent-decoding is byte-wise; decoded fields read as Go strings do, each
//   undecodable byte one U+FFFD. Errors quote byte strings as Go's %q does.
// - uri.parse refuses a non-string operand (eval_type_error); a parse failure
//   is eval_builtin_error "uri.parse: parse <quoted>: <Go's message>".
//   uri.is_valid is false for every non-string and for "", true exactly when
//   the string is non-empty and parses; it never errors.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { objectOf } from '../core/value.js';
import { parseAddr } from './uri/addr.js';
import { UriError, escapePath, fail, fromBytes, quoteBytes, toBytes, unescape, unescapeHost } from './uri/bytes.js';

// '' or ':digits' is a valid optional port; anything else is refused whole.
function splitPort(colonPort) {
  if (colonPort !== '' && !/^:[0-9]*$/.test(colonPort)) {
    fail(`invalid port ${quoteBytes(colonPort)} after host`);
  }
  return colonPort.slice(1);
}

// Go's parseHost: [hostname, port] as byte strings.
function parseHost(host) {
  if (host.includes('[')) {
    if (host[0] !== '[' || host.slice(1).includes('[')) fail('invalid IP-literal');
    const close = host.lastIndexOf(']');
    if (close < 0) fail("missing ']' in host");
    const port = splitPort(host.slice(close + 1));
    const inside = host.slice(1, close);
    const zone = inside.indexOf('%25');
    const addr = zone >= 0
      ? `${unescapeHost(inside.slice(0, zone), 'host')}%${unescapeHost(inside.slice(zone + 3), 'zone')}`
      : unescapeHost(inside, 'host');
    let is4;
    try {
      is4 = parseAddr(addr);
    } catch (err) {
      if (err instanceof UriError && err.addr) fail(`invalid host: ParseAddr(${quoteBytes(addr)}): ${err.message}`);
      throw err;
    }
    if (is4) fail('invalid IP-literal');
    return [addr, port];
  }
  const colon = host.indexOf(':');
  const port = splitPort(colon >= 0 ? host.slice(colon) : '');
  return [unescapeHost(colon >= 0 ? host.slice(0, colon) : host, 'host'), port];
}

const USERINFO_OK = "-._~%@:!$&'()*+,;=";

// Go's parseAuthority: the host first, then userinfo's characters, then its
// escapes (the userinfo itself is dropped). Returns [hostname, port].
function parseAuthority(authority) {
  const at = authority.lastIndexOf('@');
  if (at < 0) return parseHost(authority);
  const host = parseHost(authority.slice(at + 1));
  const userinfo = authority.slice(0, at);
  for (let i = 0; i < userinfo.length; i += 1) {
    const c = userinfo[i];
    const ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || USERINFO_OK.includes(c);
    if (!ok) fail('net/url: invalid userinfo');
  }
  const colon = userinfo.indexOf(':');
  unescape(colon >= 0 ? userinfo.slice(0, colon) : userinfo, 'any');
  if (colon >= 0) unescape(userinfo.slice(colon + 1), 'any');
  return host;
}

// The scheme and rest of byte string `s` under Go's getScheme: ['', s] when
// there is none.
function getScheme(s) {
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) continue;
    if ((c >= '0' && c <= '9') || c === '+' || c === '-' || c === '.') {
      if (i === 0) return ['', s];
      continue;
    }
    if (c === ':') {
      if (i === 0) fail('missing protocol scheme');
      return [s.slice(0, i).toLowerCase(), s.slice(i + 1)];
    }
    return ['', s];
  }
  return ['', s];
}

// The fields of the pre-fragment byte string `main`, Go's parse.
function parseMain(main) {
  if (/[\x00-\x1f\x7f]/.test(main)) fail('net/url: invalid control character in URL');
  const [scheme, afterScheme] = getScheme(main);
  let rest = afterScheme;
  let rawQuery = '';
  const q = rest.indexOf('?');
  if (q >= 0) {
    rawQuery = rest.slice(q + 1);
    rest = rest.slice(0, q);
  }
  const fields = { scheme, raw_query: rawQuery };
  if (!rest.startsWith('/')) {
    if (scheme !== '') return fields;
    if (rest.split('/')[0].includes(':')) fail('first path segment in URL cannot contain colon');
  }
  if ((scheme !== '' || !rest.startsWith('///')) && rest.startsWith('//')) {
    const after = rest.slice(2);
    const slash = after.indexOf('/');
    const [hostname, port] = parseAuthority(slash >= 0 ? after.slice(0, slash) : after);
    fields.hostname = hostname;
    fields.port = port;
    rest = slash >= 0 ? after.slice(slash) : '';
  }
  const path = unescape(rest, 'any');
  fields.path = path;
  fields.raw_path = escapePath(path) === rest ? path : rest;
  return fields;
}

const FIELD_ORDER = ['scheme', 'hostname', 'port', 'path', 'raw_path', 'raw_query', 'fragment'];

// uri.parse's object for input string `input`, or a UriError carrying Go's
// whole message after "uri.parse: ".
function parseUri(input) {
  const bytes = toBytes(input);
  const hash = bytes.indexOf('#');
  const main = hash >= 0 ? bytes.slice(0, hash) : bytes;
  let fields;
  try {
    fields = parseMain(main);
  } catch (err) {
    if (err instanceof UriError) fail(`parse ${quoteBytes(main)}: ${err.message}`);
    throw err;
  }
  if (hash >= 0 && hash < bytes.length - 1) {
    try {
      fields.fragment = unescape(bytes.slice(hash + 1), 'any');
    } catch (err) {
      if (err instanceof UriError) fail(`parse ${quoteBytes(bytes)}: ${err.message}`);
      throw err;
    }
  }
  const pairs = [];
  for (const name of FIELD_ORDER) {
    const value = fields[name];
    if (value !== undefined && value !== '') pairs.push([name, fromBytes(value)]);
  }
  return objectOf(pairs);
}

function uriParse(value) {
  operandOf('uri.parse', 1, value, 'string');
  try {
    return parseUri(value);
  } catch (err) {
    if (err instanceof UriError) throw builtinError('uri.parse', err.message);
    throw err;
  }
}

function uriIsValid(value) {
  if (typeof value !== 'string' || value === '') return false;
  try {
    parseUri(value);
    return true;
  } catch (err) {
    if (err instanceof UriError) return false;
    throw err;
  }
}

defineBuiltin('uri.parse', { fn: ([value]) => uriParse(value) });
defineBuiltin('uri.is_valid', { fn: ([value]) => uriIsValid(value) });
