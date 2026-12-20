// Array positions for json.patch's edit tree, as OPA v1.23.0's internal/edittree reads them (toIndex over
// util.Atoi64, Apache-2.0, Copyright The OPA Authors): a number of integer text, or a string of one ("-" is the end
// of the array), 64-bit and signed, a fraction of zeros allowed ("1.0", "1."), no exponent.

import { builtinError } from '../../core/operands.js';
import { isNumber } from '../../core/value.js';

const INT64_MAX = 2n ** 63n - 1n;
const BODY = /^\d*(?:\.0*)?$/;

/** The error json.patch reports for `message`. */
export const patchError = (message) => builtinError('json.patch', message);

/** Go's util.Atoi64 of `text`: a bigint, or null where it refuses the text. */
export function atoi64(text) {
  const signed = text.startsWith('-') || text.startsWith('+');
  const body = signed ? text.slice(1) : text;
  if (body.length === 0 || body.length > 19 || !BODY.test(body)) return null;
  const whole = body.split('.')[0];
  const magnitude = BigInt(whole === '' ? '0' : whole);
  const value = text.startsWith('-') ? -magnitude : magnitude;
  if (value > INT64_MAX || value < -INT64_MAX - 1n) return null;
  return value;
}

/** The array position `key` names in an array of `length` elements, as a bigint; throws as OPA's toIndex. */
export function positionOf(length, key) {
  if (isNumber(key)) {
    const n = atoi64(key.text);
    if (n === null) throw patchError('invalid number type for indexing');
    return n;
  }
  if (typeof key !== 'string') throw patchError('invalid type for indexing');
  if (key === '-') return BigInt(length);
  const n = atoi64(key);
  if (n === null) throw patchError('invalid string for indexing');
  if (key !== '0' && key.startsWith('0')) throw patchError('leading zeros are not allowed in JSON paths');
  return n;
}

/** Whether the bigint `n` is a position from `low` to `high`, both included. */
export const within = (n, low, high) => n >= BigInt(low) && n <= BigInt(high);

// Where OPA's edit tree panics (its bookkeeping broken, below): the run crashes, so no answer is OPA's.
const broken = (i) => patchError(`invalid index ${i} in the edit tree of an array`);

/**
 * The edits of one array, kept as OPA's EditTree keeps them: `inserted` a bit per current element (1: an inserted or
 * unfolded child, held in `scalars` or `composites` by its current index; 0: the next original element not yet
 * eliminated), `eliminated` a bit per original element. Moving the children above an insertion or deletion moves the
 * scalar children first, then the composite ones, each by clearing its old index in BOTH maps: a scalar child moved
 * onto the index of a composite child still to move is cleared with it, leaving an index with no child (OPA's own
 * answers depend on that: a later unfold there reads the original array, a render there panics).
 */
export class ArrayEdits {
  constructor(length) {
    this.inserted = new Array(length).fill(0);
    this.eliminated = new Array(length).fill(0);
    this.scalars = new Map();
    this.composites = new Map();
  }

  get length() {
    return this.inserted.length;
  }

  /** The child at the current index `at`: {composite: false, val: value} or {composite: true, val: node}. */
  entryAt(at) {
    if (this.scalars.has(at)) return { composite: false, val: this.scalars.get(at) };
    if (this.composites.has(at)) return { composite: true, val: this.composites.get(at) };
    return undefined;
  }

  clear(i) {
    this.scalars.delete(i);
    this.composites.delete(i);
  }

  // The children from `from` on, [scalar indexes, composite indexes] ascending.
  childrenFrom(from) {
    const s = [];
    const c = [];
    for (let i = from; i < this.inserted.length; i++) {
      if (this.inserted[i] !== 1) continue;
      if (this.scalars.has(i)) s.push(i);
      else if (this.composites.has(i)) c.push(i);
      else throw broken(i);
    }
    return [s, c];
  }

  shift(indexes, map, by) {
    for (const i of indexes) {
      const v = map.get(i);
      this.clear(i);
      map.set(i + by, v);
    }
  }

  /** Inserts the child `entry` ({composite, val}) at `at` (0..length). */
  insertAt(at, entry) {
    const [s, c] = this.childrenFrom(at);
    this.shift(s.reverse(), this.scalars, 1);
    this.shift(c.reverse(), this.composites, 1);
    this.inserted.splice(at, 0, 1);
    (entry.composite ? this.composites : this.scalars).set(at, entry.val);
  }

  // An original element removed "bleeds through": it eliminates the n-th original element still standing, n being
  // its rank among the current original elements.
  removeAt(at) {
    const [s, c] = this.childrenFrom(at + 1);
    this.clear(at);
    this.shift(s, this.scalars, -1);
    this.shift(c, this.composites, -1);
    if (this.inserted[at] === 0) {
      let rank = 0;
      for (let i = 0; i < at; i++) if (this.inserted[i] === 0) rank++;
      let j = 0;
      for (; j < this.eliminated.length; j++) {
        if (this.eliminated[j] === 1) continue;
        if (rank === 0) break;
        rank--;
      }
      if (j === this.eliminated.length) throw broken(at);
      this.eliminated[j] = 1;
    }
    this.inserted.splice(at, 1);
  }

  /** The current elements: `base` the original array, `renderNode(node)` a composite child's value. */
  render(base, renderNode) {
    const out = [];
    let next = 0;
    for (let i = 0; i < this.inserted.length; i++) {
      if (this.inserted[i] === 0) {
        while (next < this.eliminated.length && this.eliminated[next] === 1) next++;
        if (next === this.eliminated.length) throw broken(i);
        out.push(base[next]);
        next++;
        continue;
      }
      const entry = this.entryAt(i);
      if (entry === undefined) throw broken(i);
      out.push(entry.composite ? renderNode(entry.val) : entry.val);
    }
    return out;
  }
}
