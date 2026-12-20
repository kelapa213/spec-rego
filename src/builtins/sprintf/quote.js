// Go's strconv quoting for fmt's %q: a string in double quotes (Quote, or QuoteToASCII with the plus flag) and a rune
// in single quotes (QuoteRune, QuoteRuneToASCII). After Go's strconv (appendEscapedRune): Copyright The Go Authors,
// BSD-3-Clause licence. Printable is Go's IsPrint: a letter, mark, number, punctuation or symbol, or the ASCII space.
//
// OPA v1.23.0 is built with Go 1.27, whose tables are Unicode 17.0; the runtime's \p{...} classes may be older
// (node 22: Unicode 15.1 or 16.0). LATER_PRINTABLE holds every code point Go 1.27 prints that Unicode 15.0 left
// unassigned (pairs of first, last; read from OPA's own %q), so a runtime of Unicode 15.0 to 17.0 answers as Go does.

const GRAPHIC = /[\p{L}\p{M}\p{N}\p{P}\p{S}]/u;
const CONTROL_ESCAPES = new Map([[7, 'a'], [8, 'b'], [12, 'f'], [10, 'n'], [13, 'r'], [9, 't'], [11, 'v']]);

const LATER_PRINTABLE = [
  0x88f, 0x88f, 0x897, 0x897, 0xc5c, 0xc5c, 0xcdc, 0xcdc, 0x1acf, 0x1add, 0x1ae0, 0x1aeb, 0x1b4e, 0x1b4f, 0x1b7f,
  0x1b7f, 0x1c89, 0x1c8a, 0x20c1, 0x20c1, 0x2427, 0x2429, 0x2b96, 0x2b96, 0x2ffc, 0x2fff, 0x31e4, 0x31e5, 0x31ef,
  0x31ef, 0xa7cb, 0xa7cf, 0xa7d2, 0xa7d2, 0xa7d4, 0xa7d4, 0xa7da, 0xa7dc, 0xa7f1, 0xa7f1, 0xfbc3, 0xfbd2, 0xfd90,
  0xfd91, 0xfdc8, 0xfdce, 0x105c0, 0x105f3, 0x10940, 0x10959, 0x10d40, 0x10d65, 0x10d69, 0x10d85, 0x10d8e, 0x10d8f,
  0x10ec2, 0x10ec7, 0x10ed0, 0x10ed8, 0x10efa, 0x10efc, 0x11380, 0x11389, 0x1138b, 0x1138b, 0x1138e, 0x1138e,
  0x11390, 0x113b5, 0x113b7, 0x113c0, 0x113c2, 0x113c2, 0x113c5, 0x113c5, 0x113c7, 0x113ca, 0x113cc, 0x113d5,
  0x113d7, 0x113d8, 0x113e1, 0x113e2, 0x116d0, 0x116e3, 0x11b60, 0x11b67, 0x11bc0, 0x11be1, 0x11bf0, 0x11bf9,
  0x11db0, 0x11ddb, 0x11de0, 0x11de9, 0x11f5a, 0x11f5a, 0x13460, 0x143fa, 0x16100, 0x16139, 0x16d40, 0x16d79,
  0x16ea0, 0x16eb8, 0x16ebb, 0x16ed3, 0x16ff2, 0x16ff6, 0x187f8, 0x187ff, 0x18cff, 0x18cff, 0x18d09, 0x18d1e,
  0x18d80, 0x18df2, 0x1cc00, 0x1ccfc, 0x1cd00, 0x1ceb3, 0x1ceba, 0x1ced0, 0x1cee0, 0x1cef0, 0x1e5d0, 0x1e5fa,
  0x1e5ff, 0x1e5ff, 0x1e6c0, 0x1e6de, 0x1e6e0, 0x1e6f5, 0x1e6fe, 0x1e6ff, 0x1f6d8, 0x1f6d8, 0x1f777, 0x1f77a,
  0x1f8b2, 0x1f8bb, 0x1f8c0, 0x1f8c1, 0x1f8d0, 0x1f8d8, 0x1fa54, 0x1fa57, 0x1fa89, 0x1fa8a, 0x1fa8e, 0x1fa8f,
  0x1fabe, 0x1fabe, 0x1fac6, 0x1fac6, 0x1fac8, 0x1fac8, 0x1facd, 0x1facd, 0x1fadc, 0x1fadc, 0x1fadf, 0x1fadf,
  0x1fae9, 0x1faea, 0x1faef, 0x1faef, 0x1fbcb, 0x1fbef, 0x1fbfa, 0x1fbfa, 0x2b73a, 0x2b73f, 0x2cea2, 0x2cead,
  0x2ebf0, 0x2ee5d, 0x323b0, 0x33479,
];

function laterPrintable(r) {
  for (let i = 0; i < LATER_PRINTABLE.length && LATER_PRINTABLE[i] <= r; i += 2) {
    if (r <= LATER_PRINTABLE[i + 1]) return true;
  }
  return false;
}

/** strconv.IsPrint of the rune `r`. */
export function isPrint(r) {
  if (r < 0x80) return r >= 0x20 && r < 0x7f;
  return GRAPHIC.test(String.fromCodePoint(r)) || laterPrintable(r);
}

const hexDigits = (r, n) => r.toString(16).padStart(n, '0');

/** The rune `r` as it stands inside a Go literal quoted by `q` (asciiOnly: QuoteToASCII's form). */
export function escapeRune(r, q, asciiOnly) {
  const ch = String.fromCodePoint(r);
  if (ch === q || ch === '\\') return `\\${ch}`;
  if (isPrint(r) && (!asciiOnly || r < 0x80)) return ch;
  const short = CONTROL_ESCAPES.get(r);
  if (short !== undefined) return `\\${short}`;
  if (r < 0x20 || r === 0x7f) return `\\x${hexDigits(r, 2)}`;
  return r < 0x10000 ? `\\u${hexDigits(r, 4)}` : `\\U${hexDigits(r, 8)}`;
}

/** `s` double-quoted: strconv.Quote, or QuoteToASCII when asciiOnly. A lone surrogate is U+FFFD, as Go reads it. */
export function quoteString(s, asciiOnly) {
  let out = '"';
  for (const ch of s) {
    const r = ch.codePointAt(0);
    out += escapeRune(r >= 0xd800 && r <= 0xdfff ? 0xfffd : r, '"', asciiOnly);
  }
  return `${out}"`;
}

// The \uXXXX or \UXXXXXXXX escape the core's Quote wrote at `i` of a Rego text, as the rune it stands for: its length
// and code point, or null when it is no such escape.
function escapeAt(text, i) {
  const n = text[i + 1] === 'u' ? 4 : text[i + 1] === 'U' ? 8 : 0;
  const hex = text.slice(i + 2, i + 2 + n);
  if (n === 0 || !/^[0-9a-f]+$/.test(hex) || hex.length !== n) return null;
  return { size: n + 2, r: parseInt(hex, 16) };
}

/**
 * A Rego text (core textOf) with every \u or \U escape of a rune Go prints written as the rune itself: the core quotes
 * by the runtime's Unicode tables, Go 1.27 by Unicode 17.0. A doubled backslash is a literal one and is kept.
 */
export function printLaterRunes(text) {
  if (!text.includes('\\')) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const j = text.indexOf('\\', i);
    if (j < 0) break;
    out += text.slice(i, j);
    const esc = escapeAt(text, j);
    if (esc !== null && esc.r <= 0x10ffff && isPrint(esc.r)) {
      out += String.fromCodePoint(esc.r);
      i = j + esc.size;
    } else {
      const size = esc === null ? 2 : esc.size;
      out += text.slice(j, j + size);
      i = j + size;
    }
  }
  return out + text.slice(i);
}
