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
  const states = effect._states;
  if (states) for (const state of states) state.deps.delete(effect);

  const previous = active;
  const current = (active = {getters: new Set(), setters: new Set()});
  try {
    effect();
  } catch (error) {
    // Put the previous dependencies back. They were dropped above and the throw skips the
    // re-registration below, so a binding that threw once would be left out of every
    // later update: reported once, then silently never run again.
    if (states) for (const state of states) state.deps.add(effect);
    throw error;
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

  // An effect with no dependencies can never re-run, so no owner needs to hold it. The
  // owner is claimed on the first tracked run and kept for every later one, so a binding
  // an effect creates while re-running belongs to the region being re-rendered, and the
  // effect is never pushed onto its owner twice.
  if (tracked && effect._owner === undefined) {
    effect._owner = owner ?? null;
    owner?.effects.push(effect);
  }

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

// Runs callback without recording what it reads, for work that must happen during an
// effect without becoming one of its dependencies.
export function untracked(callback) {
  const previous = active;
  active = null;
  try {
    return callback();
  } finally {
    active = previous;
  }
}

function flush() {
  let n = 0;
  // Always clear the pending set, even if an effect throws. Leaving it set would stop
  // update from ever queueing another microtask, silently freezing every later change.
  try {
    while (updates.size) {
      // Two effects writing each other's state would never settle. Report and stop,
      // rather than throwing from a microtask where nothing can catch it.
      if (++n > MAX_FLUSH) {
        console.error("echox: circular dependency, updates did not settle");
        return;
      }
      const effects = new Set();
      for (const state of updates) for (const effect of state.deps) effects.add(effect);
      updates = new Set();
      for (const effect of effects) {
        // An effect disposed earlier in this same pass — by a join clearing the clones it
        // replaced — must stay disposed, not be re-run and re-registered.
        if (effect._states === null) continue;
        try {
          // Re-run under the owner it was born with, so what it creates is owned too.
          run(effect._owner, () => track(effect));
        } catch (error) {
          // Report and carry on. One broken binding must not abandon the others pending
          // in this batch, and throwing from a microtask is uncatchable anyway.
          console.error(error);
        }
      }
    }
  } finally {
    updates = null;
  }
}

// Owners form a tree, so disposing a component also disposes the bindings created inside
// it, including those a data join made for clones it has since replaced.
export function nest() {
  const node = {effects: [], cleanups: [], children: [], parent: owner ?? null};
  owner?.children.push(node);
  return node;
}

// Registers a teardown with the current owner, run when that owner is cleared. Lifetime
// lives in the owner tree and nowhere else, so clearing an owner releases everything
// made under it — a nested component's effect cleanups included.
export function onCleanup(callback) {
  owner?.cleanups.push(callback);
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

  // Effects are untracked first, so nothing can re-run while tearing down. One cleanup
  // that throws must not strand the rest, and clearing also happens during a re-render,
  // where a throw would be uncatchable.
  for (const cleanup of node.cleanups) {
    try {
      cleanup();
    } catch (error) {
      console.error(error);
    }
  }
  node.cleanups.length = 0;
}

// Disposes an owner and unlinks it from its parent, for a region that is rebuilt rather
// than reused: left linked, every spent region would stay on the parent for its lifetime.
export function detach(node) {
  clear(node);
  const siblings = node.parent?.children;
  if (siblings === undefined) return;
  const index = siblings.indexOf(node);
  if (index >= 0) siblings.splice(index, 1);
}
