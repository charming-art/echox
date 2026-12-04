import {clear, nest, onCleanup, read, run, track, untracked, update, written} from "./track.js";

const TYPE_FRAGMENT = 11;

const UNSET = Symbol("unset");

const isFunction = (value) => typeof value === "function";

const DISPOSED = "echox: this reactive has been disposed";

// Views awaiting teardown, swept when the document changes.
const views = [];

let observer = null;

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
    this._mounted = 0;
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
          // Outside tracking: state the cleanup reads is not a dependency of the effect.
          if (isFunction(cleanup)) untracked(cleanup);
          cleanup = define(scope);
        });
        // Registered with the owner rather than held here, so clearing an owner anywhere
        // in the tree runs it — a component inside a data join's row included.
        onCleanup(() => isFunction(cleanup) && cleanup());
      }
    });

    return scope;
  }
  // Renders the DOM and returns it. The node owns the lifetime: once it has been added to
  // the document and later removed, the view is disposed, and the scope with it once no
  // view is left.
  view(render) {
    const scope = this.scope();

    // A region per view, so unmounting one of several views disposes its own bindings and
    // leaves the others, which all shared this owner before. Disposing the builder still
    // reaches every view, since each region is a child of its owner.
    let node;
    let region;
    run(this._owner, () => {
      region = nest();
      run(region, () => (node = render(scope)));
    });

    if (node?.nodeType) {
      this._mounted++;
      observe(node, () => {
        clear(region);
        // The scope outlives any one view, so its effects are torn down with the last.
        if (--this._mounted === 0) this.dispose();
      });
    }

    return node;
  }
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
  const roots = node.nodeType === TYPE_FRAGMENT ? Array.from(node.childNodes) : [node];
  // Held weakly, or this list would keep every view ever rendered alive for the life of
  // the page, including one built and dropped without being mounted, which nothing else
  // will ever come back to dispose.
  views.push({roots: roots.map((root) => new WeakRef(root)), dispose, mounted: false});
  if (observer === null && typeof MutationObserver !== "undefined") {
    observer = new MutationObserver(sweep);
    observer.observe(document, {childList: true, subtree: true});
  }
}

function sweep(records) {
  // Mounting is read from the records as well as from the tree: a root appended and
  // removed again inside one batch is already disconnected by the time this runs, and
  // looking only at the tree would leave it undisposed for good.
  const added = new Set();
  for (const record of records) for (const node of record.addedNodes) added.add(node);

  for (let i = views.length - 1; i >= 0; i--) {
    const view = views[i];
    const roots = view.roots.map(deref);

    // Nothing left to watch: the roots are gone and no one can mount or remove them now.
    if (roots.every(isGone)) {
      views.splice(i, 1);
      continue;
    }
    if (roots.some(isConnected)) {
      view.mounted = true;
      continue;
    }
    if (!view.mounted && !roots.some((root) => added.has(root))) continue;
    views.splice(i, 1);
    view.dispose();
  }
}

function deref(ref) {
  return ref.deref();
}

function isGone(node) {
  return node === undefined;
}

function isConnected(node) {
  return node?.isConnected === true;
}

export default function reactive() {
  return new Reactive();
}
