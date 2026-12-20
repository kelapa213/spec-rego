// json.patch's tree of pending edits: a close port of OPA v1.23.0's internal/edittree (Apache-2.0, Copyright The OPA
// Authors), kept to what topdown/json.go's applyPatches calls. A node holds a value as it was when the node was made
// (OPA's messages quote that value, not the edited one) and the edits under it: for an object or a set, a child entry
// per key ({key, composite, val}: a scalar value, a child node, or GONE for a deletion); for an array, its slots
// (json-patch/slots.js). A node whose value is undefined is the deleted root. render() builds the edited value.

import { textOf } from '../../core/text.js';
import { arrayOf, equal, isArray, isObject, isSet, keyOf, objectOf, setOf, typeName } from '../../core/value.js';
import { ArrayEdits, patchError, positionOf, within } from './slots.js';

const GONE = Object.freeze({ gone: true });
const GO_TYPES = { string: 'ast.String', number: 'ast.Number', boolean: 'ast.Boolean', null: 'ast.Null' };

const isComposite = (v) => isArray(v) || isObject(v) || isSet(v);
const valueKind = (v) => (v === undefined ? 'deleted' : typeName(v));
const nodeKind = (entry) => (entry.composite ? 'composite' : 'scalar');
const found = (v) => `${textOf(v)} (type: ${GO_TYPES[typeName(v)]})`;

// Go's Ref.String() of a one-term ref: a string as it is, any other value as its text.
const refText = (key) => (typeof key === 'string' ? key : textOf(key));

export class EditNode {
  constructor(value) {
    this.reset(value);
  }

  reset(value) {
    this.value = value;
    this.kids = isObject(value) || isSet(value) ? new Map() : null;
    this.edits = isArray(value) ? new ArrayEdits(value.length) : null;
  }

  // A set is collapsed before a composite key is used on it: its edits are rendered into its value.
  collapse() {
    this.value = this.render();
    this.kids = new Map();
  }

  entryOf(key, value) {
    const composite = isComposite(value);
    const child = new EditNode(value);
    return [{ key, composite, val: composite ? child : value }, child];
  }

  /** Inserts `value` under `key` and answers the new child node (unlinked when the value is a scalar). */
  insert(key, value) {
    switch (valueKind(this.value)) {
      case 'deleted':
        throw patchError('deleted node encountered during insert operation');
      case 'object':
        return this.insertKeyed(key, value);
      case 'set':
        if (!equal(key, value)) {
          throw patchError(`set key ${textOf(key)} does not equal value to be inserted ${textOf(value)}`);
        }
        if (isComposite(key)) this.collapse();
        return this.insertKeyed(key, value);
      case 'array': {
        const at = positionOf(this.edits.length, key);
        if (!within(at, 0, this.edits.length)) throw patchError('index for array insertion out of bounds');
        const [entry, child] = this.entryOf(key, value);
        this.edits.insertAt(Number(at), entry);
        return child;
      }
      default:
        throw patchError(`expected composite type, found value: ${found(this.value)}`);
    }
  }

  insertKeyed(key, value) {
    const [entry, child] = this.entryOf(key, value);
    this.kids.set(keyOf(key), entry);
    return child;
  }

  /** Deletes the child under `key`. */
  remove(key) {
    switch (valueKind(this.value)) {
      case 'deleted':
        throw patchError('deleted node encountered during delete operation');
      case 'object':
        return this.removeFromObject(key);
      case 'set':
        return this.removeFromSet(key);
      case 'array': {
        const at = positionOf(this.edits.length, key);
        if (!within(at, 0, this.edits.length - 1)) throw patchError('index for array delete out of bounds');
        return this.edits.removeAt(Number(at));
      }
      default:
        throw patchError(`expected composite type, found value: ${found(this.value)}`);
    }
  }

  removeFromObject(key) {
    const entry = this.kids.get(keyOf(key));
    if (entry === undefined) return this.removeOriginal(key);
    if (entry.val === GONE) throw patchError(`cannot delete the already deleted ${nodeKind(entry)} node for key ${textOf(key)}`);
    this.kids.set(keyOf(key), { key, composite: entry.composite, val: GONE });
    return undefined;
  }

  removeFromSet(key) {
    if (isComposite(key)) {
      this.collapse();
      return this.removeOriginal(key);
    }
    const entry = this.kids.get(keyOf(key));
    if (entry !== undefined && !entry.composite) {
      if (entry.val === GONE) throw patchError(`cannot delete the already deleted scalar node for key ${textOf(key)}`);
      if (equal(key, entry.val)) {
        this.kids.set(keyOf(key), { key, composite: false, val: GONE });
        return undefined;
      }
    }
    return this.removeOriginal(key);
  }

  // A key with no edit yet: it must be in the node's value.
  removeOriginal(key) {
    const old = isObject(this.value) ? this.value.get(key) : this.value.has(key) ? key : undefined;
    if (old === undefined) throw patchError(`cannot delete child key ${textOf(key)} that does not exist`);
    this.kids.set(keyOf(key), { key, composite: isComposite(old), val: GONE });
    return undefined;
  }

  /** The node at `path` from its `i`-th segment up to (not including) the `end`-th. */
  unfold(path, i, end) {
    if (i === end) return this;
    const key = path[i];
    switch (valueKind(this.value)) {
      case 'deleted':
        throw patchError('nil value encountered where composite value was expected');
      case 'object':
        return this.unfoldObject(key).unfold(path, i + 1, end);
      case 'set':
        return this.unfoldSet(key).unfold(path, i + 1, end);
      case 'array':
        return this.unfoldArray(key).unfold(path, i + 1, end);
      default:
        throw patchError(`expected composite type for path ${textOf(key)}, found value: ${found(this.value)}`);
    }
  }

  unfoldObject(key) {
    const entry = this.kids.get(keyOf(key));
    if (entry !== undefined) {
      if (entry.val === GONE) {
        throw patchError(`cannot unfold the already deleted ${nodeKind(entry)} node for key ${textOf(key)}`);
      }
      return entry.composite ? entry.val : new EditNode(entry.val);
    }
    const old = this.value.get(key);
    if (old === undefined) throw patchError(`path ${textOf(key)} does not exist in object term ${textOf(this.value)}`);
    return this.insert(key, old);
  }

  unfoldSet(key) {
    if (isComposite(key)) this.collapse();
    else {
      const entry = this.kids.get(keyOf(key));
      if (entry !== undefined && !entry.composite) {
        if (entry.val === GONE) throw patchError(`cannot unfold the already deleted scalar node for key ${textOf(key)}`);
        return new EditNode(entry.val);
      }
    }
    if (!this.value.has(key)) throw patchError(`path ${refText(key)} does not exist in set term ${textOf(this.value)}`);
    return this.insert(key, key);
  }

  // A child at the index is taken as it is; anything else (an original element, or an index whose child OPA's
  // bookkeeping lost) is looked up in the node's value at the CURRENT index, as OPA does, then replaced by a child.
  unfoldArray(key) {
    const at = positionOf(this.edits.length, key);
    if (within(at, 0, this.edits.length - 1)) {
      const entry = this.edits.entryAt(Number(at));
      if (entry !== undefined) return entry.composite ? entry.val : new EditNode(entry.val);
    }
    if (!within(at, 0, this.value.length - 1)) {
      throw patchError(`path ${at} does not exist in array term ${textOf(this.value)}`);
    }
    const old = this.value[Number(at)];
    if (!within(at, 0, this.edits.length - 1)) throw patchError('index for array delete out of bounds');
    this.edits.removeAt(Number(at));
    const [entry, child] = this.entryOf(key, old);
    this.edits.insertAt(Number(at), entry);
    return child;
  }

  /** The edited value, or undefined for the deleted root. */
  render() {
    switch (valueKind(this.value)) {
      case 'object':
        return this.renderKeyed((pairs) => objectOf(pairs), this.value.entries(), (e) => [e.key, this.renderEntry(e)]);
      case 'set':
        return this.renderKeyed((items) => setOf(items), this.value.values().map((v) => [v]), (e) => this.renderEntry(e));
      case 'array':
        return arrayOf(this.edits.render(this.value, (node) => node.render()));
      default:
        return this.value;
    }
  }

  renderEntry(entry) {
    return entry.composite ? entry.val.render() : entry.val;
  }

  // The edited children first, then every original member whose key has no edit.
  renderKeyed(build, members, edited) {
    if (this.kids.size === 0) return this.value;
    const out = [];
    for (const entry of this.kids.values()) if (entry.val !== GONE) out.push(edited(entry));
    for (const member of members) {
      if (!this.kids.has(keyOf(member[0]))) out.push(member.length === 1 ? member[0] : member);
    }
    return build(out);
  }
}
