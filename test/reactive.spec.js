import {describe, expect, test, vi} from "vitest";
import {reactive, html, track} from "../src/index.js";
import {sleep} from "./sleep.js";

describe("reactive", () => {
  test("reactive().state(key, value) should define readable state.", () => {
    const d = reactive().state("count", 0).state("name", "John").scope();
    expect(d.count).toBe(0);
    expect(d.name).toBe("John");
  });

  test("reactive().state(key, value) should be assignable.", () => {
    const d = reactive().state("count", 0).scope();
    d.count++;
    expect(d.count).toBe(1);
  });

  test("reactive() chain should return the builder itself.", () => {
    const s = reactive();
    expect(s.state("count", 0)).toBe(s);
    expect(s.computed("double", (d) => d.count * 2)).toBe(s);
    expect(s.effect(() => {})).toBe(s);
  });

  test("reactive().computed(key, fn) should derive state.", async () => {
    const d = reactive()
      .state("count", 0)
      .computed("double", (d) => d.count * 2)
      .scope();

    expect(d.double).toBe(0);
    d.count++;
    await sleep(0);
    expect(d.double).toBe(2);
  });

  test("reactive().computed(key, fn) should not care about definition order.", async () => {
    const d = reactive()
      .computed("double", (d) => d.count * 2)
      .state("count", 0)
      .scope();

    expect(d.double).toBe(0);
    d.count++;
    await sleep(0);
    expect(d.double).toBe(2);
  });

  test("reactive().computed(key, fn) should chain and batch to one update.", async () => {
    const triple = vi.fn((d) => d.double * 3);
    const d = reactive()
      .state("count", 0)
      .computed("double", (d) => d.count * 2)
      .computed("triple", triple)
      .scope();

    expect(d.triple).toBe(0);
    expect(triple).toHaveBeenCalledTimes(1);
    d.count++;
    d.count++;
    await sleep(0);
    expect(d.triple).toBe(12);
    expect(triple).toHaveBeenCalledTimes(2);
  });

  test("reactive().effect(fn) should run once at view, after all definitions.", () => {
    const effect = vi.fn((d) => d.count);
    reactive().effect(effect).state("count", 7).scope();
    expect(effect).toHaveBeenCalledTimes(1);
    expect(effect).toHaveBeenLastCalledWith(expect.objectContaining({}));
  });

  test("reactive().effect(fn) should re-run when read state changes, batched.", async () => {
    const effect = vi.fn((d) => d.count);
    const d = reactive().state("count", 0).effect(effect).scope();
    expect(effect).toHaveBeenCalledTimes(1);
    d.count++;
    d.count++;
    d.count++;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);
  });

  test("reactive().effect(fn) should not re-run when the value is unchanged.", async () => {
    const effect = vi.fn((d) => d.count);
    const d = reactive().state("count", 0).effect(effect).scope();
    d.count = 0;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(1);
  });

  test("reactive().effect(fn) should run its cleanup before each re-run.", async () => {
    const cleanup = vi.fn();
    const d = reactive()
      .state("count", 0)
      .effect((d) => (d.count, cleanup))
      .scope();

    expect(cleanup).toHaveBeenCalledTimes(0);
    d.count++;
    await sleep(0);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  test("reactive() should track new deps gained in a conditional branch.", async () => {
    const effect = vi.fn((d) => d.count > 0 && d.name);
    const d = reactive().state("count", 0).state("name", "jack").effect(effect).scope();

    expect(effect).toHaveBeenCalledTimes(1);
    d.name = "jane"; // Not yet a dependency.
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(1);

    d.count++;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);

    d.name = "jim"; // Now a dependency.
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(3);
  });

  test("reactive() should not make a self-writing effect its own dependency.", async () => {
    const effect = vi.fn((d) => d.count++);
    reactive().state("count", 0).effect(effect).scope();
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(1);
  });

  test("reactive() should allow method names as state names.", () => {
    const d = reactive().state("state", 1).state("effect", 2).state("view", 3).scope();
    expect(d.state).toBe(1);
    expect(d.effect).toBe(2);
    expect(d.view).toBe(3);
  });

  test("reactive().view(render) should return what render returns.", () => {
    const el = document.createElement("div");
    expect(reactive().view(() => el)).toBe(el);
  });

  test("reactive().view(render) should run effect cleanups once its root is removed.", async () => {
    const cleanup = vi.fn();
    const node = reactive()
      .state("count", 0)
      .effect(() => cleanup)
      .view(() => document.createElement("div"));

    document.body.append(node);
    await sleep(0);
    expect(cleanup).toHaveBeenCalledTimes(0);

    node.remove();
    await sleep(0);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  test("reactive().view(render) should stop effects once its root is removed.", async () => {
    const effect = vi.fn((d) => d.count);
    let scope;
    const node = reactive()
      .state("count", 0)
      .effect(effect)
      .view((d) => ((scope = d), document.createElement("div")));

    document.body.append(node);
    scope.count++;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);

    node.remove();
    await sleep(0);

    scope.count++;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2); // No longer tracked.
  });

  test("reactive().view(render) should not dispose a node that was never mounted.", async () => {
    const cleanup = vi.fn();
    reactive()
      .effect(() => cleanup)
      .view(() => document.createElement("div"));

    // Mutate the document so the observer sweeps, proving the guard holds.
    const other = document.createElement("span");
    document.body.append(other);
    other.remove();
    await sleep(0);

    expect(cleanup).toHaveBeenCalledTimes(0);
  });
});

describe("track", () => {
  test("track(fn) should run immediately and re-run on change.", async () => {
    const d = reactive().state("count", 0).scope();
    const el = document.createElement("div");
    const update = vi.fn(() => (el.textContent = d.count));

    track(update);
    expect(el.textContent).toBe("0");

    d.count++;
    await sleep(0);
    expect(el.textContent).toBe("1");
    expect(update).toHaveBeenCalledTimes(2);
  });

  test("track(fn) should keep updating a node that is mounted later.", async () => {
    const d = reactive().state("count", 0).scope();
    const el = document.createElement("div");
    track(() => (el.textContent = d.count));

    await sleep(20); // Previously a GC timer dropped unmounted effects here.
    document.body.append(el);
    d.count = 5;
    await sleep(0);
    expect(el.textContent).toBe("5");

    el.remove();
  });

  test("track(fn) should keep updating when the effect returns a fragment.", async () => {
    const d = reactive().state("count", 0).scope();
    const host = document.createElement("div");
    document.body.append(host);

    track(() => {
      const fragment = document.createDocumentFragment();
      fragment.append(document.createElement("p"), document.createElement("p"));
      host.textContent = d.count;
      return fragment; // A fragment is permanently disconnected.
    });

    d.count = 3;
    await sleep(0);
    expect(host.textContent).toBe("3");

    host.remove();
  });

  test("track(fn) should report and stop rather than hang on mutually writing effects.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = reactive().state("a", 0).state("b", 0).scope();
    track(() => (d.b = d.a + 1));
    track(() => (d.a = d.b + 1));

    d.a = 1;
    await sleep(0); // Settles instead of hanging.
    expect(error).toHaveBeenCalledWith(expect.stringContaining("circular dependency"));

    error.mockRestore();
  });
});

describe("composition", () => {
  // The documented pattern: a reusable reactive is a function returning the chain, so
  // each call gets its own state and composes by plain interpolation.
  function Counter({initial = 0} = {}) {
    return reactive()
      .state("count", initial)
      .view((d) => html`<button ${{onclick: () => d.count++}}>${() => d.count}</button>`);
  }

  test("a reactive should interpolate into another template.", () => {
    const node = html`<div>${Counter({initial: 5})}</div>`;
    expect(node.querySelector("button").textContent).toBe("5");
  });

  test("two instances should hold independent state.", async () => {
    const node = html`<div>${Counter({initial: 0})}${Counter({initial: 10})}</div>`;
    const [first, second] = node.querySelectorAll("button");

    first.click();
    await sleep(0);
    expect(first.textContent).toBe("1");
    expect(second.textContent).toBe("10");
  });

  test("a stateless reactive should need no reactive().", () => {
    const Toggle = ({label}) => html`<button>${label}</button>`;
    expect(html`<div>${Toggle({label: "hi"})}</div>`.textContent).toBe("hi");
  });

  test("a child should track a parent's state through a prop getter.", async () => {
    const Label = ({text}) => html`<span>${text}</span>`;

    let scope;
    const node = reactive()
      .state("theme", "light")
      .view((d) => ((scope = d), html`<div>${Label({text: () => d.theme})}</div>`));

    expect(node.textContent).toBe("light");
    scope.theme = "dark";
    await sleep(0);
    expect(node.textContent).toBe("dark");
  });
});

describe("reactive().scope()", () => {
  test("should return a usable scope with no DOM involved.", () => {
    const d = reactive()
      .state("count", 1)
      .computed("double", (s) => s.count * 2)
      .scope();
    expect(d.count).toBe(1);
    expect(d.double).toBe(2);
  });

  test("should be idempotent, returning the same scope.", () => {
    const rx = reactive().state("count", 0);
    expect(rx.scope()).toBe(rx.scope());
  });

  // Calling scope() twice used to run every effect again and make each cleanup run four
  // times over two calls.
  test("should run effects once however often it is called.", () => {
    const effect = vi.fn();
    const rx = reactive().state("count", 0).effect(effect);
    rx.scope();
    rx.scope();
    rx.scope();
    expect(effect).toHaveBeenCalledTimes(1);
  });

  test("should let view build on an existing scope without re-running effects.", () => {
    const effect = vi.fn();
    const rx = reactive().state("count", 0).effect(effect);
    const d = rx.scope();
    const node = rx.view((scope) => html`<b>${() => scope.count}</b>`);

    expect(effect).toHaveBeenCalledTimes(1);
    expect(node.textContent).toBe("0");
    d.count = 5;
    expect(node.textContent).toBe("0"); // Not flushed yet.
  });

  // A scope shared by several views is what scope() exists for.
  test("should support a store shared by separate views.", async () => {
    const store = reactive().state("theme", "light").scope();
    const first = html`<i>${() => store.theme}</i>`;
    const second = html`<u>${() => store.theme}</u>`;

    expect(first.textContent).toBe("light");
    expect(second.textContent).toBe("light");

    store.theme = "dark";
    await sleep(0);
    expect(first.textContent).toBe("dark");
    expect(second.textContent).toBe("dark");
  });
});

describe("effect lifetime", () => {
  // The computed used to be owned by whichever binding read it first. Read first inside a
  // join clone, the next re-join disposed it for good and its value froze.
  test("should keep a computed alive that was first read inside a join clone.", async () => {
    const d = reactive()
      .state("n", 1)
      .state("items", [1])
      .computed("double", (s) => s.n * 2)
      .scope();
    const node = html`<ul>
      <li ${{data: () => d.items, textContent: () => d.double}}></li>
    </ul>`;

    expect(node.querySelector("li").textContent).toBe("2");
    d.n = 505;
    await sleep(0);
    expect(node.querySelector("li").textContent).toBe("1010");
  });

  // A re-join clears the bindings of the clones it replaces. Those bindings could be
  // pending in the same flush, and re-running them put them back in the dependency set.
  test("should not resurrect clone bindings a re-join disposed in the same flush.", async () => {
    const binding = vi.fn((v) => v);
    const d = reactive().state("items", [1, 2, 3]).state("tick", 0).scope();
    html`<ul>
      <li ${{data: () => d.items, title: (v) => `${binding(v)}-${d.tick}`}}></li>
    </ul>`;

    expect(binding).toHaveBeenCalledTimes(3);

    d.items = [1];
    d.tick = 1;
    await sleep(0);

    // One clone survives, so one binding should answer the next change.
    binding.mockClear();
    d.tick = 2;
    await sleep(0);
    expect(binding).toHaveBeenCalledTimes(1);
  });

  test("should stop a binding in a branch a reactive child replaced.", async () => {
    const binding = vi.fn((d) => d.tick);
    const d = reactive().state("show", true).state("tick", 0).scope();
    html`<div>${() => (d.show ? html`<i ${{title: () => binding(d)}}></i>` : null)}</div>`;

    expect(binding).toHaveBeenCalledTimes(1);

    d.show = false;
    await sleep(0);

    binding.mockClear();
    d.tick = 1;
    await sleep(0);
    expect(binding).not.toHaveBeenCalled();
  });

  test("should dispose a binding created while re-rendering.", async () => {
    const binding = vi.fn((d) => d.tick);
    const rx = reactive().state("show", false).state("tick", 0);
    const d = rx.scope();
    const node = rx.view(() => html`<div>${() => (d.show ? html`<i ${{title: () => binding(d)}}></i>` : null)}</div>`);

    document.body.append(node);
    d.show = true;
    await sleep(0);
    expect(binding).toHaveBeenCalledTimes(1);

    rx.dispose();
    binding.mockClear();
    d.tick = 1;
    await sleep(0);
    expect(binding).not.toHaveBeenCalled();
  });

  // A throwing effect used to abandon the rest of the batch, and left the pending set in
  // place so update never queued another microtask and every later change was dropped.
  test("should report a throwing effect and keep going.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = reactive().state("n", 0).scope();

    // Registered first, so it throws before the binding below is reached.
    html`<i
      >${() => {
        if (d.n > 0) throw new Error("echox test: boom");
        return d.n;
      }}</i
    >`;
    const node = html`<b>${() => d.n}</b>`;

    d.n = 1;
    await sleep(0);
    expect(error).toHaveBeenCalled();
    expect(node.textContent).toBe("1"); // The rest of the batch still ran.

    d.n = 2;
    await sleep(0);
    expect(node.textContent).toBe("2"); // And the scheduler is not wedged.

    error.mockRestore();
  });

  // The dependencies are dropped before an effect runs and re-registered after, so a
  // throw used to leave the binding out of every later update: reported once, then gone.
  test("should keep a binding that threw once, and update it next time.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = reactive().state("n", 0).scope();
    const node = html`<i
      >${() => {
        if (d.n === 1) throw new Error("echox test: boom");
        return d.n;
      }}</i
    >`;

    d.n = 1;
    await sleep(0);
    expect(error).toHaveBeenCalled();

    d.n = 2;
    await sleep(0);
    expect(node.textContent).toBe("2");

    error.mockRestore();
  });

  test("should not make state an effect's dependency by reading it in a cleanup.", async () => {
    const effect = vi.fn();
    const d = reactive()
      .state("a", 0)
      .state("b", 0)
      .effect((s) => {
        effect(s.a);
        return () => s.b;
      })
      .scope();

    expect(effect).toHaveBeenCalledTimes(1);
    d.b = 1;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(1);

    d.a = 1;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);
  });

  // Both views shared the builder's owner, so unmounting either disposed the other's
  // bindings while it was still on the page.
  test("should not let one view's removal stop another that is still mounted.", async () => {
    const rx = reactive().state("n", 0);
    const d = rx.scope();
    const first = rx.view(() => html`<i>${() => d.n}</i>`);
    const second = rx.view(() => html`<u>${() => d.n}</u>`);

    document.body.append(first, second);
    await sleep(0);

    first.remove();
    await sleep(0);

    d.n = 1;
    await sleep(0);
    expect(second.textContent).toBe("1");

    second.remove();
  });

  test("should run the scope's cleanups once the last view goes.", async () => {
    const cleanup = vi.fn();
    const rx = reactive()
      .state("n", 0)
      .effect(() => cleanup);
    rx.scope();
    const first = rx.view(() => document.createElement("i"));
    const second = rx.view(() => document.createElement("u"));

    document.body.append(first, second);
    await sleep(0);

    first.remove();
    await sleep(0);
    expect(cleanup).not.toHaveBeenCalled();

    second.remove();
    await sleep(0);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  // A node appended and removed inside one mutation batch is already disconnected when
  // the observer runs, so mounting has to be learned from the records too.
  test("should dispose a view mounted and removed inside one batch.", async () => {
    const cleanup = vi.fn();
    const rx = reactive().effect(() => cleanup);
    const node = rx.view(() => document.createElement("div"));

    document.body.append(node);
    node.remove();
    await sleep(0);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});

describe("cleanup ownership", () => {
  // Cleanups used to be held on the builder, so clearing an owner stopped a nested
  // component's effects without ever running their cleanups.
  test("should run a nested component's cleanups when its parent is disposed.", () => {
    const cleanup = vi.fn();
    const Child = () =>
      reactive()
        .state("n", 0)
        .effect(() => cleanup)
        .view((d) => html`<b>${() => d.n}</b>`);

    const parent = reactive().state("x", 0);
    parent.view(() => html`<div>${Child()}</div>`);

    expect(cleanup).not.toHaveBeenCalled();
    parent.dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  // A re-join discards every clone, so each row's component is torn down. Whether the
  // list is in the document used to decide whether the cleanups ran at all.
  test.each([
    ["mounted", true],
    ["detached", false],
  ])("should run a row component's cleanups when a %s list shrinks.", async (_, mount) => {
    const cleanup = vi.fn();
    const Row = () =>
      reactive()
        .state("n", 0)
        .effect(() => cleanup)
        .view((d) => html`<b>${() => d.n}</b>`);

    const d = reactive().state("items", [1, 2, 3]).scope();
    const list = html`<ul>
      <li ${{data: () => d.items}}>${() => Row()}</li>
    </ul>`;
    if (mount) document.body.append(list);

    expect(cleanup).not.toHaveBeenCalled();

    d.items = [1];
    await sleep(0);
    expect(cleanup).toHaveBeenCalledTimes(3);

    if (mount) list.remove();
  });
});

describe("reactive().dispose()", () => {
  test("should reject reuse of a disposed builder.", () => {
    const rx = reactive().state("n", 0);
    rx.scope();
    rx.dispose();

    expect(() => rx.scope()).toThrow(/has been disposed/);
    expect(() => rx.view(() => html`<b />`)).toThrow(/has been disposed/);
  });

  test("should run effect cleanups exactly once.", () => {
    const cleanup = vi.fn();
    const rx = reactive()
      .state("n", 0)
      .effect(() => cleanup);
    rx.scope();

    expect(cleanup).toHaveBeenCalledTimes(0);
    rx.dispose();
    rx.dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  test("should stop effects from firing afterwards.", async () => {
    const effect = vi.fn((s) => s.n);
    const rx = reactive().state("n", 0).effect(effect);
    const d = rx.scope();

    d.n = 1;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);

    rx.dispose();
    d.n = 2;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);
  });

  test("should stop bindings rendered by view.", async () => {
    const rx = reactive().state("n", 0);
    const node = rx.view((d) => html`<b>${() => d.n}</b>`);
    const d = rx.scope();

    d.n = 1;
    await sleep(0);
    expect(node.textContent).toBe("1");

    rx.dispose();
    d.n = 2;
    await sleep(0);
    expect(node.textContent).toBe("1");
  });

  test("should leave dispose usable as a state name.", () => {
    const d = reactive().state("dispose", 1).state("scope", 2).state("view", 3).scope();
    expect(d.dispose).toBe(1);
    expect(d.scope).toBe(2);
    expect(d.view).toBe(3);
  });
});
