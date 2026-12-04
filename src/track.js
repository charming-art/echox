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
  return claim(effect, false);
}

// Tracks an effect that writes state other effects read — a computed. The scheduler runs
// these before plain effects in the same flush, so nothing observes a derived value that
// is one write behind the state it derives from.
export function derive(effect) {
  return claim(effect, true);
}

// Claims a function as an effect and runs it for the first time.
function claim(effect, derived) {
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
  // Marked past the guard but before the first run, so a computed whose define throws is
  // still scheduled as a computed. Marking it after the run left one that threw on its
  // first pass scheduled as a plain effect for good, and the readers it shares a pass with
  // went back to seeing it one write behind.
  effect._derived = derived;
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

// Untracks an effect and takes it off its owner, for one the engine is throwing away
// rather than disposing with its region: left on the owner, a half-made effect the next
// attempt replaces would sit there dead until the whole owner is cleared.
export function discard(effect) {
  untrack(effect);
  const effects = effect._owner?.effects;
  const index = effects === undefined ? -1 : effects.indexOf(effect);
  if (index >= 0) effects.splice(index, 1);
  effect._owner = undefined;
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
  // Effects waiting to run, kept across passes rather than recollected each time: a plain
  // effect held back while a computed catches up has to still be here when it does.
  const waiting = new Set();
  // Always clear the changed states, even if an effect throws. Left non-null, update would
  // never queue another microtask again, silently freezing every later change.
  try {
    while (updates.size || waiting.size) {
      // Effects writing each other's state, or one writing what it reads without
      // settling, would never finish. Report and stop, rather than throwing from a
      // microtask where nothing can catch it.
      if (++n > MAX_FLUSH) {
        console.error("echox: circular dependency, updates did not settle");
        // The effects held back for a computed that never settles still have an update of
        // their own to make, and it is the only one they will get: dropped with the queue,
        // a write to state that runaway never touches was lost with it.
        for (const effect of waiting) if (!effect._derived) invoke(effect);
        return;
      }
      for (const state of updates) for (const effect of state.deps) waiting.add(effect);
      updates = new Set();

      // Computed state is brought up to date first, and plain effects wait for the last of
      // it. An effect reading both a state and a computed of that state is queued by the
      // write itself, so it shared a pass with the computed and ran in whichever order the
      // set happened to yield — seeing, half the time, a derived value one write behind.
      // Waiting also means it runs once per write instead of once per ordering.
      const derived = [];
      for (const effect of waiting) if (effect._derived) derived.push(effect);
      const batch = derived.length > 0 ? derived : [...waiting];

      // Taken out before any of them runs, so one that queues itself again waits for the
      // next pass rather than being dropped from this one.
      for (const effect of batch) waiting.delete(effect);

      for (const effect of batch) invoke(effect);
    }
  } finally {
    updates = null;
  }
}

// Re-runs one effect of a batch.
function invoke(effect) {
  // An effect disposed earlier in this same pass — by a join clearing the clones it
  // replaced — must stay disposed, not be re-run and re-registered.
  if (effect._states === null) return;
  try {
    // Re-run under the owner it was born with, so what it creates is owned too.
    run(effect._owner, () => retrack(effect));
  } catch (error) {
    // Report and carry on. One broken binding must not abandon the others pending in this
    // batch, and throwing from a microtask is uncatchable anyway.
    console.error(error);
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
