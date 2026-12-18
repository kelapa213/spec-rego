// L077-regex-template: regex.template_match(template, value, delimiter_start, delimiter_end).
// Its row is in DESIGN.md "Leaves". Probed against OPA v1.23.0 (the oracle):
//
//   - All four operands must be strings, checked in order 1..4 (eval_type_error).
//   - Each delimiter must be exactly one BYTE long (Go len): a non-ASCII delimiter such as
//     "é" (2 bytes) or an emoji (4) is refused, start first. OPA's end-delimiter message
//     prints the START delimiter's length, so with a valid start it always reads "but is 1
//     long" whatever the end delimiter is; that bug is replicated verbatim.
//   - The template is scanned with a nesting depth over the delimiter characters. Outside a
//     pattern, text is literal (regexp.QuoteMeta); a start delimiter opens a pattern, an end
//     delimiter at depth 0 is unbalanced, and inside a pattern further start/end delimiters
//     only change the depth and are copied raw (so "{a{1,2}}" is the pattern "a{1,2}" and
//     "a{{b}}c" is literal "a", pattern "{b}", literal "c"). A backslash escapes nothing at
//     template level: "a\{b}c" is literal "a\" then pattern "b". Equal start and end
//     delimiters never close (the start test wins), so any occurrence is unbalanced, while a
//     template with none matches literally. Ending at depth > 0 is unbalanced too. The error
//     is eval_builtin_error `unbalanced braces in <template Go-quoted>`, whatever the
//     delimiters are.
//   - Each pattern segment is first compiled on its own as "^" + segment + "$", in template
//     order, and a refusal there is the error reported (so "{(}" reports `^($`, "{[}" reports
//     `[$`, and "{*}{[}" reports the "[" segment: "^*$" alone is a valid expression). Only
//     then is the whole "^" + literal/pattern pieces + "$" compiled, each pattern wrapped in
//     a plain capturing group "(" + pattern + ")" (so alternation stays inside its segment
//     and flag directives such as (?i)/(?m) stay scoped to it); a segment that passes alone
//     can still fail there ("{*}" and "{?a}", and a trailing backslash escaping the closing
//     group in "{a\}"). Both compiles are the RE2 engine of L073 (compileRegex), and a
//     refusal is an eval_builtin_error carrying Go's parse message. The match is anchored to
//     the whole value; "." does not cross a newline unless the pattern says (?s).

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { compileRegex } from './re2.js';

const NAME = 'regex.template_match';

// Go's regexp.QuoteMeta set: the characters it backslash-escapes in a literal.
const META = '\\.+*?()|[]{}^$';

/** The UTF-8 byte length of `s`, as Go's len counts it (a lone surrogate counts 3, as U+FFFD). */
function byteLength(s) {
  let n = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * The constructed regular expression of `template` and its pattern segments in order, or the
 * unbalanced-braces builtin error.
 */
function expressionOf(template, start, end) {
  let out = '^';
  let depth = 0;
  let segment = null;
  const segments = [];
  for (const ch of template) {
    if (ch === start) {
      if (depth === 0) {
        out += '(';
        segment = '';
      } else {
        out += ch;
        segment += ch;
      }
      depth += 1;
    } else if (ch === end) {
      if (depth === 0) throw builtinError(NAME, `unbalanced braces in ${quote(template)}`);
      depth -= 1;
      if (depth === 0) {
        out += ')';
        segments.push(segment);
        segment = null;
      } else {
        out += ch;
        segment += ch;
      }
    } else if (depth > 0) {
      out += ch;
      segment += ch;
    } else {
      out += META.includes(ch) ? `\\${ch}` : ch;
    }
  }
  if (depth !== 0) throw builtinError(NAME, `unbalanced braces in ${quote(template)}`);
  return { expression: `${out}$`, segments };
}

// regex.template_match(template, value, delimiter_start, delimiter_end): whether `value`
// matches the whole template, pattern segments and all.
function templateMatch(template, value, start, end) {
  operandOf(NAME, 1, template, 'string');
  operandOf(NAME, 2, value, 'string');
  operandOf(NAME, 3, start, 'string');
  operandOf(NAME, 4, end, 'string');
  const startBytes = byteLength(start);
  if (startBytes !== 1) {
    throw builtinError(NAME, `start delimiter has to be exactly one character long but is ${startBytes} long`);
  }
  if (byteLength(end) !== 1) {
    // OPA prints the start delimiter's length here (always 1 at this point); keep its words.
    throw builtinError(NAME, `end delimiter has to be exactly one character long but is ${startBytes} long`);
  }
  const { expression, segments } = expressionOf(template, start, end);
  let program;
  try {
    for (const segment of segments) compileRegex(`^${segment}$`);
    program = compileRegex(expression);
  } catch (err) {
    throw builtinError(NAME, err.message);
  }
  return program.exec(value) !== null;
}

defineBuiltin(NAME, { fn: ([template, value, start, end]) => templateMatch(template, value, start, end) });
