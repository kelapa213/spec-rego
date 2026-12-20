// L069-graph: graph.reachable and graph.reachable_paths, as OPA v1.23.0's topdown/reachable.go has them. The graph is
// an object from each node to its neighbours, an array or a set (any other value counts as no neighbour); the start
// nodes are an array (in order) or a set (in compare() order). A node that is not a key of the graph is never reached.
// Of equal values met more than once, the one met first is kept, as OPA's sets keep the first inserted.

import { operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, keyOf, setOf } from '../core/value.js';

const neighbours = (edges) => (isArray(edges) ? edges : isSet(edges) ? edges.values() : []);

function startNodes(name, initial) {
  if (isArray(initial)) return initial;
  if (isSet(initial)) return initial.values();
  throw operandTypeError(name, 2, initial, '{array, set}');
}

// A set built in insertion order: the first of equal values stands.
class Bag {
  constructor() {
    this.items = new Map();
  }

  has(v) {
    return this.items.has(keyOf(v));
  }

  add(v) {
    if (!this.has(v)) this.items.set(keyOf(v), v);
  }

  toSet() {
    return setOf(this.items.values());
  }
}

// Breadth first from the start nodes: a node is marked reached when it is taken from the queue and is in the graph;
// its neighbours not yet reached join the queue (so a node may wait in it more than once).
function reachable([graph, initial]) {
  operandOf('graph.reachable', 1, graph, 'object');
  const queue = [...startNodes('graph.reachable', initial)];
  const reached = new Bag();
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head];
    const edges = graph.get(node);
    if (edges === undefined) continue;
    for (const next of neighbours(edges)) if (!reached.has(next)) queue.push(next);
    reached.add(node);
  }
  return reached.toSet();
}

// Every path from `node`, depth first, `trail` the nodes before it and `seen` the nodes on it: a path ends at a node
// out of the graph (left off the path), at a node with no neighbour, or where a neighbour is already on it.
function extend(graph, node, trail, seen, out) {
  const edges = graph.get(node);
  if (edges === undefined) {
    out.add(arrayOf(trail));
    return;
  }
  const path = [...trail, node];
  const next = neighbours(edges);
  if (next.length === 0) {
    out.add(arrayOf(path));
    return;
  }
  const onPath = new Set(seen).add(keyOf(node));
  for (const n of next) {
    if (onPath.has(keyOf(n))) out.add(arrayOf(path));
    else extend(graph, n, path, onPath, out);
  }
}

function reachablePaths([graph, initial]) {
  operandOf('graph.reachable_paths', 1, graph, 'object');
  const out = new Bag();
  for (const node of startNodes('graph.reachable_paths', initial)) {
    const edges = graph.get(node);
    if (edges === undefined) continue;
    const next = neighbours(edges);
    if (next.length === 0) out.add(arrayOf([node]));
    for (const n of next) extend(graph, n, [node], new Set([keyOf(node)]), out);
  }
  return out.toSet();
}

defineBuiltin('graph.reachable', { fn: reachable });
defineBuiltin('graph.reachable_paths', { fn: reachablePaths });
