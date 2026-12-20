// L061-sprintf: a number literal that starts with its decimal point, `.5`, as OPA v1.23.0's parser reads one
// (parseNumber, v1/ast/parser.go): the point, then a number token with no point of its own. The lexer core hands the
// point over as a punctuation mark, so this is the parse function of a term that starts with one. A point right
// behind the end of another term belongs to that term (`1.5.6` is no number, `x.5` no ref), and a number is neither
// indexed nor called (`.5[0]`). OPA keeps the text `.5`, which it cannot print as JSON; here the number holds its
// value's JSON text, `0.5`.

import { num } from '../../core/number.js';
import { defineSyntax, syntaxOf } from '../../core/registry.js';

const CLOSERS = new Set([')', ']', '}']);
const endsTerm = (token) => token !== undefined && (token.type !== 'punct' || CLOSERS.has(token.value));

function parseLeadingDot(p, dot) {
  const before = p.peek(-2);
  const digits = p.peek();
  const joined = endsTerm(before) && before.end === dot.start;
  if (joined || digits.type !== 'number' || digits.text.includes('.')) p.fail('expected number');
  p.next();
  if (p.adjacent() && (p.at('[') || p.at('('))) p.fail('a number is not a ref');
  return { kind: 'Scalar', value: num(`0.${digits.text}`), text: p.text(dot) };
}

if (syntaxOf('term', '.') === undefined) defineSyntax('term', '.', parseLeadingDot);
