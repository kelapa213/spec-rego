// L091-time-layout: Go's layout scanner (nextStdChunk) and name tables, shared by the
// parser and the formatter. A layout is a run of literal text and standard chunks
// taken from the reference time "Mon Jan 2 15:04:05 MST 2006": the scanner finds the
// first standard chunk in the remaining layout, everything before it is one literal.
// "Jan"/"Mon" only count when the next character is not a lowercase letter (so
// "Janx" is literal text, "January" the long month); a fractional chunk is a "." or
// "," and a run of one repeated digit, all "0" or all "9", not followed by a digit.

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
export const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const ZERO_FIELDS = { 1: 'month0', 2: 'day0', 3: 'hour120', 4: 'minute0', 5: 'second0', 6: 'year2' };
const ZONE_PATTERNS = ['-07:00:00', '-070000', '-07:00', '-0700', '-07'];
const ISO_PATTERNS = ['Z07:00:00', 'Z070000', 'Z07:00', 'Z0700', 'Z07'];
const isLower = (ch) => ch >= 'a' && ch <= 'z';
const isDigit = (ch) => ch >= '0' && ch <= '9';

// The chunk a letter starts ("January", "Mon", "MST", "PM", ...), or null.
function alphaAt(layout, i) {
  const rest = layout.slice(i);
  const table = [
    ['January', 'monthLong'], ['Monday', 'weekdayLong'], ['MST', 'zoneName'],
    ['PM', 'pmUpper'], ['pm', 'pmLower'],
  ];
  for (const [text, std] of table) if (rest.startsWith(text)) return { std, len: text.length };
  if (rest.startsWith('Jan') && !isLower(layout[i + 3])) return { std: 'monthName', len: 3 };
  if (rest.startsWith('Mon') && !isLower(layout[i + 3])) return { std: 'weekday', len: 3 };
  return null;
}

// The chunk a digit starts ("2006", "01", "15", "2", ...), or null.
function digitAt(layout, i) {
  const rest = layout.slice(i);
  const c = layout[i];
  if (c === '0') {
    if (rest.startsWith('002')) return { std: 'yday0', len: 3 };
    if (ZERO_FIELDS[layout[i + 1]]) return { std: ZERO_FIELDS[layout[i + 1]], len: 2 };
    return null;
  }
  if (c === '1') return layout[i + 1] === '5' ? { std: 'hour24', len: 2 } : { std: 'month', len: 1 };
  if (c === '2') return rest.startsWith('2006') ? { std: 'year', len: 4 } : { std: 'day', len: 1 };
  const single = { 3: 'hour12', 4: 'minute', 5: 'second' }[c];
  return single ? { std: single, len: 1 } : null;
}

// The chunk punctuation starts (a zone, a fraction, "_2"/"__2"), or null.
function punctAt(layout, i) {
  const rest = layout.slice(i);
  const c = layout[i];
  if (c === '-' || c === 'Z') {
    const hit = (c === '-' ? ZONE_PATTERNS : ISO_PATTERNS).find((pat) => rest.startsWith(pat));
    return hit ? { std: 'zone', len: hit.length } : null;
  }
  if (c === '.' || c === ',') {
    const d = layout[i + 1];
    if (d !== '0' && d !== '9') return null;
    let j = i + 1;
    while (layout[j] === d) j += 1;
    if (isDigit(layout[j])) return null;
    return { std: d === '0' ? 'frac0' : 'frac9', len: j - i, width: j - i - 1 };
  }
  if (c === '_') {
    if (rest.startsWith('__2')) return { std: 'ydaySpace', len: 3 };
    if (rest.startsWith('_2')) return { std: 'daySpace', len: 2 };
  }
  return null;
}

// The standard chunk starting at layout[i], as {std, len, width?}, or null.
function stdAt(layout, i) {
  return alphaAt(layout, i) ?? digitAt(layout, i) ?? punctAt(layout, i);
}

/** The layout as chunks: {std, text, width?}, literals under std 'literal'. */
export function scanLayout(layout) {
  const chunks = [];
  let i = 0;
  while (i < layout.length) {
    let at = -1;
    let hit = null;
    for (let j = i; j < layout.length && !hit; j += 1) {
      hit = stdAt(layout, j);
      if (hit) at = j;
    }
    if (!hit) {
      chunks.push({ std: 'literal', text: layout.slice(i) });
      break;
    }
    if (at > i) chunks.push({ std: 'literal', text: layout.slice(i, at) });
    chunks.push({ ...hit, text: layout.slice(at, at + hit.len) });
    i = at + hit.len;
  }
  return chunks;
}
