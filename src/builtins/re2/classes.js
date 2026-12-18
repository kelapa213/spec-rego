// L073-re2 character classes: Go's regexp/syntax classes over runes (code points; a lone
// surrogate in the text or the pattern reads as U+FFFD, as Go reads invalid UTF-8). A class is
// a predicate on a code point. Perl classes (\d \s \w) and POSIX classes ([:alpha:]) are the
// ASCII sets Go defines; \p{Name} is a Unicode category, script or one of Go's few property
// tables (Any, Assigned, ASCII, Cntrl, Digit, Punct), its name folded as Go folds it (case,
// underscores and spaces ignored) and its membership read from JavaScript's Unicode tables,
// which DESIGN.md accepts where the two agree. Case-insensitive matching is Go's simple fold:
// a literal matches by fold key, a class by testing every fold partner of the rune.

// Runes whose simple fold differs from their lowercase mapping (Go's SimpleFold cycles):
// long s folds with s, final sigma with sigma, micro sign with mu.
const FOLD_SPECIAL = new Map([[0x17f, 0x73], [0x3c2, 0x3c3], [0xb5, 0x3bc]]);
const FOLD_PARTNERS = new Map([
  [0x17f, [0x53, 0x73]], [0x53, [0x17f]], [0x73, [0x17f]],
  [0x3c2, [0x3a3, 0x3c3]], [0x3a3, [0x3c2]], [0x3c3, [0x3c2]],
  [0xb5, [0x39c, 0x3bc]], [0x39c, [0xb5]], [0x3bc, [0xb5]],
  [0x212a, [0x4b, 0x6b]], [0x4b, [0x212a]], [0x6b, [0x212a]],
]);

function singleCp(text) {
  const cps = [...text];
  return cps.length === 1 ? cps[0].codePointAt(0) : null;
}

/** Go's simple-fold key of a code point: fold partners share it, nothing else does. */
export function foldKey(cp) {
  const special = FOLD_SPECIAL.get(cp);
  if (special !== undefined) return special;
  const lower = singleCp(String.fromCodePoint(cp).toLowerCase());
  return lower === null ? cp : lower;
}

/** Every code point that folds with `cp` (itself included), for a folded class test. */
export function foldPartners(cp) {
  const ch = String.fromCodePoint(cp);
  const out = new Set([cp, ...(FOLD_PARTNERS.get(cp) ?? [])]);
  for (const mapped of [ch.toLowerCase(), ch.toUpperCase()]) {
    const partner = singleCp(mapped);
    if (partner !== null && foldKey(partner) === foldKey(cp)) out.add(partner);
  }
  return [...out];
}

const range = (lo, hi) => [lo, hi];
const PERL = {
  d: [range(0x30, 0x39)],
  s: [range(0x09, 0x0a), range(0x0c, 0x0d), range(0x20, 0x20)],
  w: [range(0x30, 0x39), range(0x41, 0x5a), range(0x5f, 0x5f), range(0x61, 0x7a)],
};

const POSIX = {
  alnum: [range(0x30, 0x39), range(0x41, 0x5a), range(0x61, 0x7a)],
  alpha: [range(0x41, 0x5a), range(0x61, 0x7a)],
  ascii: [range(0x00, 0x7f)],
  blank: [range(0x09, 0x09), range(0x20, 0x20)],
  cntrl: [range(0x00, 0x1f), range(0x7f, 0x7f)],
  digit: [range(0x30, 0x39)],
  graph: [range(0x21, 0x7e)],
  lower: [range(0x61, 0x7a)],
  print: [range(0x20, 0x7e)],
  punct: [range(0x21, 0x2f), range(0x3a, 0x40), range(0x5b, 0x60), range(0x7b, 0x7e)],
  space: [range(0x09, 0x0d), range(0x20, 0x20)],
  upper: [range(0x41, 0x5a)],
  word: PERL.w,
  xdigit: [range(0x30, 0x39), range(0x41, 0x46), range(0x61, 0x66)],
};

/** The ranges of a Perl class letter (d, s, w), or null. */
export function perlRanges(letter) {
  return PERL[letter] ?? null;
}

/** The ranges of a POSIX class name (alpha, digit, ...), or null. */
export function posixRanges(name) {
  return POSIX[name] ?? null;
}

// Go's unicode.Categories: short codes and long names, each to its JavaScript gc value
// (Cased_Letter is Lu, Ll and Lt together, spelled as three tests).
const CATEGORIES = {
  c: 'C', cc: 'Cc', cf: 'Cf', cn: 'Cn', co: 'Co', cs: 'Cs',
  l: 'L', ll: 'Ll', lm: 'Lm', lo: 'Lo', lt: 'Lt', lu: 'Lu',
  m: 'M', mc: 'Mc', me: 'Me', mn: 'Mn',
  n: 'N', nd: 'Nd', nl: 'Nl', no: 'No',
  p: 'P', pc: 'Pc', pd: 'Pd', pe: 'Pe', pf: 'Pf', pi: 'Pi', po: 'Po', ps: 'Ps',
  s: 'S', sc: 'Sc', sk: 'Sk', sm: 'Sm', so: 'So',
  z: 'Z', zl: 'Zl', zp: 'Zp', zs: 'Zs',
  casedletter: 'Lu|Ll|Lt', closepunctuation: 'Pe', connectorpunctuation: 'Pc', control: 'Cc',
  currencysymbol: 'Sc', dashpunctuation: 'Pd', decimalnumber: 'Nd', enclosingmark: 'Me',
  finalpunctuation: 'Pf', format: 'Cf', initialpunctuation: 'Pi', letter: 'L',
  letternumber: 'Nl', lineseparator: 'Zl', lowercaseletter: 'Ll', mark: 'M',
  mathsymbol: 'Sm', modifierletter: 'Lm', modifiersymbol: 'Sk', nonspacingmark: 'Mn',
  number: 'N', openpunctuation: 'Ps', other: 'C', otherletter: 'Lo', othernumber: 'No',
  otherpunctuation: 'Po', othersymbol: 'So', paragraphseparator: 'Zp', privateuse: 'Co',
  punctuation: 'P', separator: 'Z', spaceseparator: 'Zs', spacingmark: 'Mc',
  surrogate: 'Cs', symbol: 'S', titlecaseletter: 'Lt', unassigned: 'Cn', uppercaseletter: 'Lu',
};

// Go's unicode.Scripts: the long names only (no four-letter codes), folded as Go folds them.
const SCRIPTS = [
  'Adlam Ahom Anatolian_Hieroglyphs Arabic Armenian Avestan Balinese Bamum Bassa_Vah Batak',
  'Bengali Bhaiksuki Bopomofo Brahmi Braille Buginese Buhid Canadian_Aboriginal Carian',
  'Caucasian_Albanian Chakma Cham Cherokee Chorasmian Common Coptic Cuneiform Cypriot',
  'Cypro_Minoan Cyrillic Deseret Devanagari Dives_Akuru Dogra Duployan Egyptian_Hieroglyphs',
  'Elbasan Elymaic Ethiopic Garay Georgian Glagolitic Gothic Grantha Greek Gujarati',
  'Gunjala_Gondi Gurmukhi Gurung_Khema Han Hangul Hanifi_Rohingya Hanunoo Hatran Hebrew',
  'Hiragana Imperial_Aramaic Inherited Inscriptional_Pahlavi Inscriptional_Parthian Javanese',
  'Kaithi Kannada Katakana Kawi Kayah_Li Kharoshthi Khitan_Small_Script Khmer Khojki',
  'Khudawadi Kirat_Rai Lao Latin Lepcha Limbu Linear_A Linear_B Lisu Lycian Lydian',
  'Mahajani Makasar Malayalam Mandaic Manichaean Marchen Masaram_Gondi Medefaidrin',
  'Meetei_Mayek Mende_Kikakui Meroitic_Cursive Meroitic_Hieroglyphs Miao Modi Mongolian',
  'Mro Multani Myanmar Nabataean Nag_Mundari Nandinagari New_Tai_Lue Newa Nko Nushu',
  'Nyiakeng_Puachue_Hmong Ogham Ol_Chiki Ol_Onal Old_Hungarian Old_Italic',
  'Old_North_Arabian Old_Permic Old_Persian Old_Sogdian Old_South_Arabian Old_Turkic',
  'Old_Uyghur Oriya Osage Osmanya Palmyrene Pau_Cin_Hau Phags_Pa Phoenician',
  'Psalter_Pahlavi Rejang Runic Samaritan Saurashtra Sharada Shavian Siddham SignWriting',
  'Sinhala Sogdian Sora_Sompeng Soyombo Sundanese Sunuwar Syloti_Nagri Syriac Tagalog',
  'Tagbanwa Tai_Le Tai_Tham Tai_Viet Takri Tamil Tangsa Tangut Telugu Thaana Thai Tibetan',
  'Tifinagh Tirhuta Todhri Toto Tulu_Tigalari Ugaritic Vai Vithkuqi Wancho Warang_Citi',
  'Yezidi Yi Zanabazar_Square',
].join(' ').split(' ');

const foldName = (name) => name.toLowerCase().replace(/[ _]/g, '');
const SCRIPT_BY_FOLDED = new Map(SCRIPTS.map((name) => [foldName(name), name]));

// Go's other \p tables: the property tables of unicode.Properties that syntax knows, plus
// Any and Assigned. Each maps to a JavaScript \p test, or a range test for ASCII.
const PROPERTIES = { any: null, assigned: 'Assigned', ascii: 'ASCII', cntrl: 'gc=Cc', digit: 'gc=Nd', punct: 'gc=P' };

const tableCache = new Map();

function tableTest(spec) {
  let test = tableCache.get(spec);
  if (test === undefined) {
    const re = new RegExp(`^(?:${spec.split('|').map((part) => `\\p{${part}}`).join('|')})$`, 'u');
    test = (cp) => re.test(String.fromCodePoint(cp));
    tableCache.set(spec, test);
  }
  return test;
}

/**
 * The predicate of Go's \p{name} (name as written, unfolded), or null when Go knows no such
 * table. The predicate takes a code point.
 */
export function unicodePredicate(name) {
  const folded = foldName(name);
  if (Object.hasOwn(PROPERTIES, folded)) {
    const spec = PROPERTIES[folded];
    return spec === null ? () => true : tableTest(spec);
  }
  const category = CATEGORIES[folded];
  if (category !== undefined) return tableTest(category.split('|').map((gc) => `gc=${gc}`).join('|'));
  const script = SCRIPT_BY_FOLDED.get(folded);
  if (script !== undefined) return tableTest(`sc=${script}`);
  return null;
}

/**
 * A class predicate from its items: ranges [[lo, hi], ...] and set predicates (each already
 * signed, as \D or [[:^alpha:]] inside a class is), negated as a whole when `negated`, and
 * fold-closed when `fold` (a rune matches when any fold partner is in the positive class).
 */
export function classPredicate(ranges, sets, negated, fold) {
  const positive = (cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi) || sets.some((set) => set(cp));
  const test = fold ? (cp) => foldPartners(cp).some(positive) : positive;
  return negated ? (cp) => !test(cp) : test;
}

/** The predicate of a signed set item (\d, \D, \p{L}, [[:^alpha:]]) as a class member. */
export function setPredicate(ranges, predicate, negated) {
  if (predicate !== null) return negated ? (cp) => !predicate(cp) : predicate;
  const test = (cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
  return negated ? (cp) => !test(cp) : test;
}
