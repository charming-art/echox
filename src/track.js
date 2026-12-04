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
  // An effect's dependencies and owner are kept on the function itself, so tracking one
  // function twice collapses the two into a single effect, owned by whichever tracked it
  // first: the other owner can never dispose it. Each call needs a function of its own.
  // Only a function holding neither is free to track again: testing the dependencies alone
  // let one through whose dependencies had since shrunk to none but which an owner still
  // held, which is the very leak this guards.
  if (effect._states === null) {
    // Its owner disposed it, so the next owner may take it.
    effect._owner = undefined;
  } else if (effect._states?.size || effect._owner !== undefined) {
    throw new Error("echox: this effect is already tracked; track a function of its own");
  }
  return retrack(effect);
}

// Re-runs an effect that is already tracked, which only the scheduler does.
function retrack(effect) {
  const states = effect._states;
  const previous = active;
  const current = (active = {effect, getters: new Set()});
  try {
    effect();
  } catch (error) {
    // A binding that threw must not be left out of every later update: it is reported
    // once and has to run again. So keep what it depended on before, alongside whatever
    // it managed to read this time.
    if (states) for (const state of states) read(state);
    throw error;
  } finally {
    active = previous;
    effect._states = current.getters;

    // An effect with no dependencies can never re-run, so no owner needs to hold it. The
    // owner is claimed on the first tracked run and kept for every later one, so a binding
    // an effect creates while re-running belongs to the region being re-rendered, and the
    // effect is never pushed onto its owner twice. Claimed even when the run threw, since
    // the effect keeps its dependencies and will run again: left unclaimed it was an
    // effect no dispose could reach, and the retry fixed its owner as null for good.
    if (current.getters.size > 0 && effect._owner === undefined) {
      effect._owner = owner ?? null;
      owner?.effects.push(effect);
    }
  }

  // Dependencies are reconciled after the run rather than dropped before it, so the effect
  // is a dependency of each state as it reads it. That is what makes an effect that writes
  // what it reads behave the same way whatever else reads that state: its own write always
  // has a listener, so it always queues another pass, which settles when the write stops
  // changing anything and is reported as a circular dependency when it does not. Dropping
  // them first left the write visible only when a sibling reader kept the set non-empty.
  // Removal still has to happen, or the effect would keep re-running for a state a
  // conditional branch no longer reads.
  if (states) for (const state of states) if (!current.getters.has(state)) state.deps.delete(effect);

  return current.getters.size > 0;
}

export function read(state) {
  if (active === null) return;
  active.getters.add(state);
  state.deps.add(active.effect);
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
      // Effects writing each other's state, or one writing what it reads without
      // settling, would never finish. Report and stop, rather than throwing from a
      // microtask where nothing can catch it.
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
          run(effect._owner, () => retrack(effect));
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

function clear(node) {
  // Each list is taken before it is walked, since a cleanup may dispose a sibling and
  // detaching one splices this node's children: walked live, whatever had shifted into
  // the gap was skipped, left tracked and never torn down.
  for (const child of node.children.splice(0)) clear(child);
  for (const effect of node.effects.splice(0)) untrack(effect);

  // Effects are untracked first, so nothing can re-run while tearing down. One cleanup
  // that throws must not strand the rest, and clearing also happens during a re-render,
  // where a throw would be uncatchable.
  for (const cleanup of node.cleanups.splice(0)) {
    try {
      cleanup();
    } catch (error) {
      console.error(error);
    }
  }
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
