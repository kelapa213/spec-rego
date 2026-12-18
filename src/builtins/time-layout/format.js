// L091-time-layout: Go's Time.Format for an arbitrary layout, in UTC (the zone name
// is the caller's: "UTC", or "GMT" for that zone). A ".000" chunk prints exactly its
// width of fractional digits, capped at the nine nanoseconds hold; a ".999" chunk
// prints up to its width, trailing zeros dropped, and nothing at all - separator
// included - when no digit survives. Numeric zones print "+00..." at this offset
// and the ISO spellings print "Z".

import { DAYS_LONG, DAYS_SHORT, MONTHS_LONG, MONTHS_SHORT, scanLayout } from './chunks.js';

const pad = (n, width) => String(n).padStart(width, '0');
const hour12 = (h) => (h % 12 === 0 ? 12 : h % 12);

function fracText(chunk, nanos) {
  const digits = pad(nanos, 9);
  if (chunk.std === 'frac0') return chunk.text[0] + digits.slice(0, Math.min(chunk.width, 9));
  const kept = digits.slice(0, Math.min(chunk.width, 9)).replace(/0+$/, '');
  return kept === '' ? '' : chunk.text[0] + kept;
}

function dateText(chunk, c) {
  switch (chunk.std) {
    case 'year': return pad(c.year, 4);
    case 'year2': return pad(c.year % 100, 2);
    case 'month': return String(c.month);
    case 'month0': return pad(c.month, 2);
    case 'monthName': return MONTHS_SHORT[c.month - 1];
    case 'monthLong': return MONTHS_LONG[c.month - 1];
    case 'day': return String(c.day);
    case 'day0': return pad(c.day, 2);
    case 'daySpace': return String(c.day).padStart(2, ' ');
    case 'yday0': return pad(c.yday, 3);
    case 'ydaySpace': return String(c.yday).padStart(3, ' ');
    case 'weekday': return DAYS_SHORT[c.weekday];
    default: return DAYS_LONG[c.weekday];
  }
}

function chunkText(chunk, c, zoneName) {
  if (chunk.std === 'literal') return chunk.text;
  if (chunk.std === 'zoneName') return zoneName;
  if (chunk.std === 'zone') {
    return chunk.text[0] === 'Z' ? 'Z' : `+${chunk.text.slice(1).replaceAll('7', '0')}`;
  }
  if (chunk.std === 'frac0' || chunk.std === 'frac9') return fracText(chunk, c.nanos);
  switch (chunk.std) {
    case 'hour24': return pad(c.hour, 2);
    case 'hour12': return String(hour12(c.hour));
    case 'hour120': return pad(hour12(c.hour), 2);
    case 'minute': return String(c.minute);
    case 'minute0': return pad(c.minute, 2);
    case 'second': return String(c.second);
    case 'second0': return pad(c.second, 2);
    case 'pmUpper': return c.hour < 12 ? 'AM' : 'PM';
    case 'pmLower': return c.hour < 12 ? 'am' : 'pm';
    default: return dateText(chunk, c);
  }
}

/** The civil time `c` (civilOf's shape) written under `layout`. */
export function formatLayout(layout, c, zoneName) {
  return scanLayout(layout).map((chunk) => chunkText(chunk, c, zoneName)).join('');
}
