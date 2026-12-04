import {clear, nest, read, run, track, update, written} from "./track.js";

const TYPE_FRAGMENT = 11;

const UNSET = Symbol("unset");

const isFunction = (value) => typeof value === "function";

// Views awaiting teardown, swept when the document changes.
const views = [];

let observer = null;

// A lazy builder. State, computed and effect definitions are collected, then join
// materializes the scope and runs the effects, and view renders the DOM. Because the
// builder and the scope are separate objects, method names are never reserved as state
// names, and teardown can live on the builder.
class Reactive {
  constructor() {
    this._defs = new Map();
    this._effects = [];
    this._scope = null;
    this._owner = null;
    this._cleanups = [];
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
  join() {
    if (this._scope !== null) return this._scope;

    const scope = (this._scope = materialize(this._defs));
    this._owner = nest();

    run(this._owner, () => {
      for (const define of this._effects) {
        let cleanup;
        track(() => {
          if (isFunction(cleanup)) cleanup();
          cleanup = define(scope);
        });
        this._cleanups.push(() => isFunction(cleanup) && cleanup());
      }
    });

    return scope;
  }
  // Renders the DOM and returns it. The node owns the lifetime: once it has been added to
  // the document and later removed, the scope is disposed.
  view(render) {
    const scope = this.join();
    let node;
    run(this._owner, () => (node = render(scope)));
    if (node?.nodeType) observe(node, () => this.dispose());
    return node;
  }
  dispose() {
    if (this._owner !== null) clear(this._owner);
    for (const cleanup of this._cleanups) cleanup();
    this._cleanups.length = 0;
  }
}

function materialize(defs) {
  const states = new Map();
  for (const [key, def] of defs) states.set(key, {...def, deps: new Set()});

  const scope = new Proxy(Object.create(null), {
    get(target, key) {
      const state = states.get(key);
      if (state === undefined) return target[key];
      // Computed states resolve on first read, so definition order does not matter.
      if (state.value === UNSET) {
        state.value = undefined;
        track(() => (scope[key] = state.define(scope)));
      }
      read(state);
      return state.value;
    },
    set(target, key, value) {
      const state = states.get(key);
      if (state === undefined) return (target[key] = value), true;
      written(state); // Marks a self-write, so an effect is not its own dependency.
      if (state.value !== value) {
        state.value = value;
        update(state);
      }
      return true;
    },
  });

  return scope;
}

// Disposes once the view's roots have been mounted and then removed again. A view is
// never disposed before it is mounted, and a fragment's children are captured up front
// because appending the fragment empties it.
function observe(node, dispose) {
  const nodes = node.nodeType === TYPE_FRAGMENT ? Array.from(node.childNodes) : [node];
  views.push({nodes, dispose, mounted: false});
  if (observer === null && typeof MutationObserver !== "undefined") {
    observer = new MutationObserver(sweep);
    observer.observe(document, {childList: true, subtree: true});
  }
}

function sweep() {
  for (let i = views.length - 1; i >= 0; i--) {
    const view = views[i];
    if (view.nodes.some(isConnected)) {
      view.mounted = true;
    } else if (view.mounted) {
      views.splice(i, 1);
      view.dispose();
    }
  }
}

function isConnected(node) {
  return node.isConnected;
}

export default function reactive() {
  return new Reactive();
}
