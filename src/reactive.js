import {derive, detach, nest, onCleanup, read, run, track, untracked, update} from "./track.js";

const UNSET = Symbol("unset");

const isFunction = (value) => typeof value === "function";

const DISPOSED = "echox: this reactive has been disposed";

const MATERIALIZED = "echox: this reactive is already materialized; declare before scope or view";

// A lazy builder. State, computed and effect definitions are collected, then scope
// materializes them and runs the effects, and view renders the DOM. Because the
// builder and the scope are separate objects, method names are never reserved as state
// names, and teardown can live on the builder.
class Reactive {
  constructor() {
    this._defs = new Map();
    this._effects = [];
    this._scope = null;
    this._owner = null;
    this._disposed = false;
  }
  state(key, value) {
    this._declare();
    this._defs.set(key, {key, value, define: null});
    return this;
  }
  computed(key, define) {
    this._declare();
    this._defs.set(key, {key, value: UNSET, define});
    return this;
  }
  effect(define) {
    this._declare();
    this._effects.push(define);
    return this;
  }
  // The definitions are read once, when the scope is materialized, so one added afterwards
  // would never be seen: the state was a plain property of the scope rather than a
  // reactive one, and the effect simply never ran.
  _declare() {
    if (this._disposed) throw new Error(DISPOSED);
    if (this._scope !== null) throw new Error(MATERIALIZED);
  }
  // Materializes the scope and runs the effects, after every definition is registered so
  // declaration order does not matter. Idempotent, so view can build on it.
  scope() {
    if (this._disposed) throw new Error(DISPOSED);
    if (this._scope !== null) return this._scope;

    this._owner = nest();
    const scope = (this._scope = materialize(this._defs, this._owner));

    run(this._owner, () => {
      for (const define of this._effects) {
        let cleanup;
        // Reported and stepped over, the way a re-run is in flush. One effect that throws
        // on its first run must not abort the effects declared after it: the scope is
        // already cached by then, so a retry is a no-op and they would stay dead for good.
        try {
          track(() => {
            // Forgotten before it runs, so a define that throws does not leave the same
            // teardown behind to run a second time on the next pass.
            const previous = cleanup;
            cleanup = undefined;
            // Outside tracking: state the cleanup reads is not a dependency of the effect.
            if (isFunction(previous)) untracked(previous);
            cleanup = define(scope);
          });
        } catch (error) {
          console.error(error);
        }
        // Registered with the owner rather than held here, so clearing an owner anywhere
        // in the tree runs it — a component inside a data join's row included. Registered
        // even when the first run threw, since a later one may yet set a cleanup.
        onCleanup(() => isFunction(cleanup) && cleanup());
      }
    });

    return scope;
  }
  // Renders the DOM and returns it. Rendering under the owner is what ties the bindings
  // to this builder, so dispose reaches them — and reaches a component created inside
  // this render too, since its owner nests under this one.
  view(render) {
    const scope = this.scope();
    let node;
    run(this._owner, () => (node = render(scope)));
    return node;
  }
  // Stops every binding and effect under this builder, runs the effect cleanups, and
  // reaches anything created inside its views. Lifetime is explicit: nothing infers it
  // from the DOM, so a view removed from the document keeps running until disposed.
  dispose() {
    this._disposed = true;
    // Detached rather than cleared: a component disposed inside a longer-lived one would
    // otherwise leave its spent owner on the parent for the parent's whole life.
    if (this._owner !== null) detach(this._owner);
  }
}

function materialize(defs, owner) {
  const states = new Map();
  for (const [key, def] of defs) states.set(key, {...def, deps: new Set()});

  const scope = new Proxy(Object.create(null), {
    get(target, key) {
      const state = states.get(key);
      if (state === undefined) return target[key];
      // Computed states resolve on first read, so definition order does not matter. The
      // scope owns them, not whichever binding read first: owned by a data join's clone,
      // a computed would be disposed for good by the next re-join.
      if (state.value === UNSET) {
        state.value = undefined;
        // Derived rather than plain: the scheduler runs it ahead of the effects that read
        // this key, so none of them sees a value one write behind.
        run(owner, () => derive(() => (scope[key] = state.define(scope))));
      }
      read(state);
      return state.value;
    },
    set(target, key, value) {
      const state = states.get(key);
      if (state === undefined) return (target[key] = value), true;
      // Nothing to do when the value is unchanged, which is also what lets an effect
      // write what it reads: its own write is what re-runs it, and an idempotent one
      // settles on the second pass.
      if (state.value !== value) {
        state.value = value;
        update(state);
      }
      return true;
    },
  });

  return scope;
}

export default function reactive() {
  return new Reactive();
}
