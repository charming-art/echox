import {clear, nest, onCleanup, read, run, track, untracked, update, written} from "./track.js";

const UNSET = Symbol("unset");

const isFunction = (value) => typeof value === "function";

const DISPOSED = "echox: this reactive has been disposed";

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
    this._defs.set(key, {key, value, define: null});
    return this;
  }
  computed(key, define) {
    this._defs.set(key, {key, value: UNSET, define});
    return this;
  }
  effect(define) {
    this._effects.push(define);
    return this;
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
        track(() => {
          // Forgotten before it runs, so a define that throws does not leave the same
          // teardown behind to run a second time on the next pass.
          const previous = cleanup;
          cleanup = undefined;
          // Outside tracking: state the cleanup reads is not a dependency of the effect.
          if (isFunction(previous)) untracked(previous);
          cleanup = define(scope);
        });
        // Registered with the owner rather than held here, so clearing an owner anywhere
        // in the tree runs it — a component inside a data join's row included.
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
    if (this._owner !== null) clear(this._owner);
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
        run(owner, () => track(() => (scope[key] = state.define(scope))));
      }
      read(state);
      return state.value;
    },
    set(target, key, value) {
      const state = states.get(key);
      if (state === undefined) return (target[key] = value), true;
      if (state.value !== value) {
        // Marks a self-write, so an effect that writes what it reads is not its own
        // dependency. Recorded only when something changed: an identity write is no write
        // at all, and used to drop the dependency anyway, so an effect that normalizes a
        // value it reads stopped re-running the first time it had nothing to normalize.
        written(state);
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
