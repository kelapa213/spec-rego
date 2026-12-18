// L084-cidr-expand: net.cidr_expand. Its row is in DESIGN.md "Leaves".
// OPA v1.23.0 probed: the operand must be a string (eval_type_error otherwise), a string that
// is not a CIDR is eval_builtin_error "invalid CIDR address: <x>", and the result is the set of
// every address in the prefix, host and broadcast included, in Go IP text form (see
// cidr-expand/format.js). There is no size limit: a /16 yields 65536 addresses and wider
// prefixes simply yield more (a mapped /96 would be the whole IPv4 space), so the loop is
// bounded only by the prefix. A mapped CIDR with ones >= 96 expands as IPv4 (the parent
// parseCIDR already converted it).

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { setOf } from '../core/value.js';
import { parseCIDR } from './cidr.js';
import { formatIP } from './cidr-expand/format.js';

function expand(value) {
  const name = 'net.cidr_expand';
  operandOf(name, 1, value, 'string');
  const cidr = parseCIDR(value);
  if (cidr === null) throw builtinError(name, `invalid CIDR address: ${value}`);
  const bytes = [...cidr.ip.bytes];
  const count = 1n << BigInt(bytes.length * 8 - cidr.bits);
  const out = [];
  for (let i = 0n; i < count; i += 1n) {
    out.push(formatIP(bytes));
    for (let j = bytes.length - 1; j >= 0; j -= 1) {
      bytes[j] = (bytes[j] + 1) & 0xff;
      if (bytes[j] !== 0) break;
    }
  }
  return setOf(out);
}

defineBuiltin('net.cidr_expand', { fn: ([value]) => expand(value) });
