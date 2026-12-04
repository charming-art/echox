import {own, read, track, update, written} from "./track.js";

const TYPE_FRAGMENT = 11;

const UNSET = Symbol("unset");

const isFunction = (value) => typeof value === "function";

// Views awaiting teardown, swept when the document changes.
const views = [];

let observer = null;

// A lazy builder. State, computed and effect definitions are collected, then view
// materializes the scope, runs the effects and renders the DOM. Because the builder and
// the scope are separate objects, method names are never reserved as state names.
class Component {
  constructor() {
    this._defs = new Map();
    this._effects = [];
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
  view(render) {
    const scope = materialize(this._defs);
    const cleanups = [];
    let node;

    // Effects run after every definition is registered, so order does not matter. own
    // also collects the bindings render creates, so disposing the view stops those too.
    const untrackAll = own(() => {
      for (const define of this._effects) {
        let cleanup;
        track(() => {
          if (isFunction(cleanup)) cleanup();
          cleanup = define(scope);
        });
        cleanups.push(() => isFunction(cleanup) && cleanup());
      }
      node = render(scope);
    });

    if (node?.nodeType) {
      observe(node, () => {
        untrackAll();
        for (const cleanup of cleanups) cleanup();
        cleanups.length = 0;
      });
    }

    return node;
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

export default function component() {
  return new Component();
}
