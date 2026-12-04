// Dependency tracking and batched updates.
//
// An effect is a function re-run when any state it read changes. Effects belong to an
// owner, which disposes them; liveness is never inferred from the DOM, because a
// DocumentFragment is permanently disconnected and a node may be built before it is
// mounted.

const MAX_FLUSH = 1000;

let active; // The effect currently being tracked, if any.

let owner; // The owner collecting new effects, if any.

let updates = null; // States changed since the last flush, or null when none are pending.

export function track(effect) {
  const previous = active;
  const current = (active = {effect, getters: new Set(), setters: new Set()});
  let value;
  try {
    value = effect();
  } finally {
    active = previous;
  }
  for (const state of current.getters) {
    // A state both read and written by one effect is a self-cycle, not a dependency.
    if (!current.setters.has(state)) state.deps.add(effect);
  }
  effect._states = current.getters;
  owner?.effects.push(effect);
  return value;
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
  for (const state of effect._states ?? []) state.deps.delete(effect);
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
    // Re-track, so dependencies gained in a new branch are picked up.
    for (const effect of effects) track(effect);
  }
  updates = null;
}

// Runs callback with a fresh owner, returning a dispose for every effect it created.
export function own(callback) {
  const previous = owner;
  const current = (owner = {effects: []});
  try {
    callback();
  } finally {
    owner = previous;
  }
  return () => current.effects.forEach(untrack);
}
