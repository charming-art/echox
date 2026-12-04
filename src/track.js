// Dependency tracking and batched updates.
//
// An effect is a function re-run when any state it read changes. Effects belong to an
// owner, which disposes them; liveness is never inferred from the DOM, because a
// DocumentFragment is permanently disconnected and a node may be built before it is
// mounted.

const MAX_FLUSH = 1000;

let active = null; // The effect being tracked, if any.

let owner = null; // The owner collecting new effects, if any.

let updates = null; // States changed since the last flush, or null when none are pending.

// Runs effect, recording the state it reads. Returns whether it ended up with any
// dependencies, which tells a caller whether this binding can ever re-run.
export function track(effect) {
  // Drop the previous dependencies, or an effect would keep re-running for a state that
  // a conditional branch no longer reads.
  if (effect._states) for (const state of effect._states) state.deps.delete(effect);

  const previous = active;
  const current = (active = {getters: new Set(), setters: new Set()});
  try {
    effect();
  } finally {
    active = previous;
  }

  let tracked = false;
  for (const state of current.getters) {
    // A state both read and written by one effect is a self-cycle, not a dependency.
    if (current.setters.has(state)) continue;
    state.deps.add(effect);
    tracked = true;
  }
  effect._states = current.getters;

  // An effect with no dependencies can never re-run, so no owner needs to hold it.
  if (tracked) owner?.effects.push(effect);

  return tracked;
}

export function read(state) {
  active?.getters.add(state);
}

export function written(state) {
  active?.setters.add(state);
}

export function update(state) {
  if (!state.deps.size) return;
  if (updates === null) {
    updates = new Set();
    queueMicrotask(flush);
  }
  updates.add(state);
}

export function untrack(effect) {
  if (effect._states) for (const state of effect._states) state.deps.delete(effect);
  effect._states = null;
}

function flush() {
  let n = 0;
  while (updates.size) {
    // Two effects writing each other's state would never settle. Report and stop,
    // rather than throwing from a microtask where nothing can catch it.
    if (++n > MAX_FLUSH) {
      updates = null;
      console.error("echox: circular dependency, updates did not settle");
      return;
    }
    const effects = new Set();
    for (const state of updates) for (const effect of state.deps) effects.add(effect);
    updates = new Set();
    for (const effect of effects) track(effect);
  }
  updates = null;
}

// Owners form a tree, so disposing a component also disposes the bindings created inside
// it, including those a data join made for clones it has since replaced.
export function nest() {
  const node = {effects: [], children: []};
  owner?.children.push(node);
  return node;
}

export function run(node, callback) {
  const previous = owner;
  owner = node;
  try {
    callback();
  } finally {
    owner = previous;
  }
}

export function clear(node) {
  for (const child of node.children) clear(child);
  node.children.length = 0;
  for (const effect of node.effects) untrack(effect);
  node.effects.length = 0;
}

// Runs callback under a fresh owner, returning a dispose for everything it created.
export function own(callback) {
  const node = nest();
  run(node, callback);
  return () => clear(node);
}
