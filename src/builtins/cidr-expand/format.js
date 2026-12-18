// Go's net.IP.String() for the address bytes of cidr.js's contract (4 or 16 bytes), shared by
// L084-cidr-expand and L085-cidr-merge. IPv4 is dotted decimal. IPv6 is lowercase hex groups
// without leading zeros, the longest run of two or more zero groups compressed to "::" (the
// first such run on a tie, a single zero group never compressed); an IPv4-mapped address
// (::ffff:a.b.c.d) prints dotted, as Go's does. All probed against OPA v1.23.0.

function isMapped(bytes) {
  if (bytes[10] !== 0xff || bytes[11] !== 0xff) return false;
  for (let i = 0; i < 10; i += 1) if (bytes[i] !== 0) return false;
  return true;
}

// The [start, length] of the longest run of zero groups, or [-1, 0] when none reaches two.
function zeroRun(groups) {
  let best = -1;
  let bestLen = 0;
  let start = -1;
  for (let i = 0; i <= groups.length; i += 1) {
    if (i < groups.length && groups[i] === 0) {
      if (start < 0) start = i;
    } else {
      if (start >= 0 && i - start > bestLen) {
        best = start;
        bestLen = i - start;
      }
      start = -1;
    }
  }
  return bestLen >= 2 ? [best, bestLen] : [-1, 0];
}

/** Go's text form of the address `bytes` (length 4 or 16). */
export function formatIP(bytes) {
  if (bytes.length === 4) return bytes.join('.');
  if (isMapped(bytes)) return bytes.slice(12).join('.');
  const groups = [];
  for (let i = 0; i < 16; i += 2) groups.push(bytes[i] * 256 + bytes[i + 1]);
  const [runAt, runLen] = zeroRun(groups);
  const parts = groups.map((g) => g.toString(16));
  if (runAt < 0) return parts.join(':');
  const head = parts.slice(0, runAt).join(':');
  const tail = parts.slice(runAt + runLen).join(':');
  return `${head}::${tail}`;
}
