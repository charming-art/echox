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

  test("reactive().effect(fn) should not care about definition order.", async () => {
    const seen = [];
    const d = reactive()
      .effect((d) => seen.push([d.count, d.double]))
      .computed("double", (d) => d.count * 2)
      .state("count", 1)
      .scope();

    // Every declaration is registered before any effect runs, so an effect may read state
    // and computed state declared after it.
    expect(seen).toEqual([[1, 2]]);
    d.count = 3;
    await sleep(0);
    expect(seen.at(-1)).toEqual([3, 6]);
  });

  test("reactive() should compose concerns that declare state, computed and effects.", async () => {
    // Documented in the README: a concern is a function taking the builder, so a feature's
    // state, computed values and effects group together instead of by kind.
    const pages = [];
    const pagination = (r, {size}) =>
      r
        .state("page", 0)
        .state("size", size)
        .computed("offset", (d) => d.page * d.size)
        .effect((d) => pages.push(d.page));
    const selection = (r) => r.state("selected", null).computed("hasSelection", (d) => d.selected !== null);

    const d = selection(pagination(reactive(), {size: 10}))
      .state("rows", ["a"])
      .scope();

    expect(d.offset).toBe(0);
    expect(d.hasSelection).toBe(false);
    d.page = 2;
    await sleep(0);
    expect(d.offset).toBe(20);
    expect(pages).toEqual([0, 2]);
  });

  test("reactive() should accept declarations added in a loop or conditionally.", () => {
    const build = (debug) => {
      const r = reactive();
      for (const [key, value] of Object.entries({a: 1, b: 2})) r.state(key, value);
      if (debug) r.computed("label", (d) => `${d.a}${d.b}`);
      return r.scope();
    };

    expect(build(true).label).toBe("12");
    expect(build(false).label).toBeUndefined();
  });

  test("reactive().computed(key, fn) should be current before an effect that reads it runs.", async () => {
    // An effect reading both a state and a computed of that state is queued by the write
    // itself, so it shared a pass with the computed and ran in whichever order the pending
    // set happened to yield: half the time it saw [3, 2], a derived value one write behind.
    const seen = [];
    const d = reactive()
      .state("count", 1)
      .computed("double", (d) => d.count * 2)
      .effect((d) => seen.push([d.count, d.double]))
      .scope();

    expect(seen).toEqual([[1, 2]]);
    d.count = 3;
    await sleep(0);
    expect(seen).toEqual([
      [1, 2],
      [3, 6],
    ]);
  });

  test("reactive().computed(key, fn) should be current through a chain of computeds.", async () => {
    // Every computed in the chain settles before the effect runs, not just the first.
    const seen = [];
    const d = reactive()
      .state("count", 1)
      .computed("double", (d) => d.count * 2)
      .computed("triple", (d) => d.double * 3)
      .effect((d) => seen.push([d.count, d.triple]))
      .scope();

    expect(seen).toEqual([[1, 6]]);
    d.count = 3;
    await sleep(0);
    expect(seen).toEqual([
      [1, 6],
      [3, 18],
    ]);
  });

  test("reactive().computed(key, fn) should be current whatever the declaration order.", async () => {
    const seen = [];
    const d = reactive()
      .effect((d) => seen.push([d.count, d.double]))
      .computed("double", (d) => d.count * 2)
      .state("count", 1)
      .scope();

    d.count = 3;
    await sleep(0);
    expect(seen).toEqual([
      [1, 2],
      [3, 6],
    ]);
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

  // A state the effect writes used to be excluded from its dependencies, which cost an
  // effect that normalizes what it reads its reactivity for good. It is an ordinary
  // dependency now: the effect re-runs on its own write and settles once there is nothing
  // left to change.
  test("reactive() should keep an effect live when it writes what it reads.", async () => {
    const effect = vi.fn((d) => (d.count = Math.min(d.count, 10)));
    const d = reactive().state("count", 0).effect(effect).scope();

    expect(effect).toHaveBeenCalledTimes(1);

    d.count = 5; // Within range, so the effect writes 5 back over 5 and settles at once.
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);
    expect(d.count).toBe(5);

    d.count = 50; // Out of range, so the write clamps and the effect re-runs on it.
    await sleep(0);
    expect(d.count).toBe(10);
    expect(effect).toHaveBeenCalledTimes(4);

    d.count = 7; // Still live after clamping.
    await sleep(0);
    expect(d.count).toBe(7);
    expect(effect).toHaveBeenCalledTimes(5);
  });

  // Dependencies and owner are kept on the function, so tracking one twice used to make a
  // single effect that only the first owner could dispose, silently.
  test("track(effect) should reject a function it is already tracking.", () => {
    const d = reactive().state("n", 0).scope();
    const effect = () => d.n;

    track(effect);
    expect(() => track(effect)).toThrow(/already tracked/);

    // Nothing is held for a function that read no state, so that one is free to re-track.
    const bare = () => {};
    track(bare);
    expect(() => track(bare)).not.toThrow();
  });

  // Testing the dependencies alone let through a function whose dependencies had shrunk
  // to none but which an owner still held — the leak the guard is there for.
  test("track(effect) should reject one still owned, whatever it last read.", async () => {
    const d = reactive().state("n", 0).scope();
    let reading = true;
    const effect = () => {
      if (reading) d.n;
    };

    reactive().view(() => (track(effect), html`<i></i>`));
    reading = false;
    d.n = 1; // Re-runs once more, reading nothing this time.
    await sleep(0);

    expect(effect._states.size).toBe(0);
    expect(() => track(effect)).toThrow(/already tracked/);
  });

  // The alternative to excluding a self-write: one that never settles is a circular
  // dependency like any other, and is reported rather than left to hang.
  test("reactive() should report an effect whose own write never settles.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = reactive()
      .state("count", 0)
      .effect((s) => s.count++)
      .scope();

    d.count = 100;
    await sleep(0);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("circular dependency"));
    error.mockRestore();
  });

  // Computed state runs ahead of the effects that read it, so a computed that never
  // settles holds them back. The cap catches it, and the effects it held back run once on
  // whatever it left behind rather than never.
  test("reactive() should report a computed whose value never settles.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const effect = vi.fn();
    const unrelated = vi.fn();
    const d = reactive()
      .state("count", 0)
      .state("other", 0)
      .computed("spin", (d) => (d.spin ?? d.count) + 1)
      .effect((d) => effect(d.spin))
      // Reads nothing the runaway touches, so its own update has to arrive regardless.
      // Held back for a computed that never settled, it was dropped with the queue: the
      // write to other never reached it at all.
      .effect((d) => unrelated(d.other))
      .scope();

    d.count = 1;
    d.other = 7;
    await sleep(0);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("circular dependency"));
    expect(unrelated).toHaveBeenLastCalledWith(7);
    expect(effect).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  test("reactive().computed(key, fn) should resolve on a later read after a define throws.", () => {
    // The sentinel that marks the key unresolved used to be cleared before the define ran
    // and never put back, so a define that threw left the key undefined for every later
    // read — long after whatever it tripped over was gone.
    let boom = true;
    const d = reactive()
      .state("a", 1)
      .computed("b", (d) => {
        if (boom) throw new Error("boom");
        return d.a * 2;
      })
      .scope();

    expect(() => d.b).toThrow(/boom/);
    boom = false;
    expect(d.b).toBe(2);
  });

  test("reactive().computed(key, fn) should keep deriving after a define throws once.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen = [];
    const d = reactive()
      .state("a", null)
      .computed("length", (d) => d.a.length)
      .effect((d) => seen.push([d.a?.length, d.length]))
      .scope();

    // The effect threw on the first pass, reading a computed whose define threw too.
    expect(seen).toEqual([]);
    d.a = "abc";
    await sleep(0);
    // One consistent pair: a computed that threw is still scheduled ahead of its readers.
    expect(seen).toEqual([[3, 3]]);
    error.mockRestore();
  });

  test("reactive().computed(key, fn) should leave nothing behind when a define throws.", () => {
    // The half-made effect was untracked but left on the owner, and since the key is put
    // back to unresolved, every later failed read added another dead closure to it.
    const r = reactive()
      .state("a", 1)
      .computed("b", (d) => {
        if (d.a) throw new Error("boom");
        return 0;
      });
    const d = r.scope();

    for (let i = 0; i < 5; i++) expect(() => d.b).toThrow(/boom/);
    expect(r._owner.effects).toHaveLength(0);
  });

  test("reactive() should reject a write to a computed key.", () => {
    const d = reactive()
      .state("a", 1)
      .computed("b", (d) => d.a * 2)
      .scope();

    expect(() => (d.b = 99)).toThrow(/"b" is computed/);
    expect(d.b).toBe(2);
  });

  test("reactive() should reject a write to a computed key before its first read.", async () => {
    const d = reactive()
      .state("a", 1)
      .computed("b", (d) => d.a * 2)
      .scope();

    // Allowed through, this write cleared the sentinel, so the define never ran: the key
    // answered 99 for good and stopped deriving, with no error.
    expect(() => (d.b = 99)).toThrow(/"b" is computed/);
    d.a = 10;
    await sleep(0);
    expect(d.b).toBe(20);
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
});

describe("cleanup ownership", () => {
  // Lifetime is explicit: a view removed from the document keeps running, and dispose is
  // what stops it. One dispose reaches every view the builder made.
  test("should keep a removed view running until it is disposed.", async () => {
    const effect = vi.fn((d) => d.n);
    const rx = reactive().state("n", 0).effect(effect);
    const d = rx.scope();
    const node = rx.view(() => html`<b>${() => d.n}</b>`);

    document.body.append(node);
    node.remove();
    await sleep(0);

    d.n = 1;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);
    expect(node.textContent).toBe("1");

    rx.dispose();
    d.n = 2;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);
    expect(node.textContent).toBe("1");
  });

  test("should dispose every view the builder made.", async () => {
    const rx = reactive().state("n", 0);
    const d = rx.scope();
    const first = rx.view(() => html`<i>${() => d.n}</i>`);
    const second = rx.view(() => html`<u>${() => d.n}</u>`);

    d.n = 1;
    await sleep(0);
    expect(first.textContent).toBe("1");
    expect(second.textContent).toBe("1");

    rx.dispose();
    d.n = 2;
    await sleep(0);
    expect(first.textContent).toBe("1");
    expect(second.textContent).toBe("1");
  });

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

  // Called before the define, the previous cleanup was left in place when the define threw,
  // so the next pass ran the same teardown a second time.
  test("a cleanup should run once per run even when the effect throws.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const cleanup = vi.fn();
    const d = reactive()
      .state("n", 0)
      .effect((s) => {
        if (s.n === 1) throw new Error("boom");
        return cleanup;
      })
      .scope();

    d.n = 1;
    await sleep(0);
    expect(cleanup).toHaveBeenCalledTimes(1);

    d.n = 2;
    await sleep(0);
    expect(cleanup).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  // The loop that runs the effects was unguarded, and the scope is already cached by the
  // time it runs, so one effect throwing aborted every effect after it for good: a retry
  // found the scope built and did nothing.
  test("an effect that throws on its first run should not abort the ones after it.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const later = vi.fn();
    const cleanup = vi.fn();
    const rx = reactive()
      .state("n", 0)
      .effect(() => {
        throw new Error("boom");
      })
      .effect((d) => (later(d.n), cleanup));

    const d = rx.scope();
    expect(later).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);

    // Registered, so it is still reactive and still has a cleanup to run.
    d.n = 1;
    await sleep(0);
    expect(later).toHaveBeenCalledTimes(2);

    // Its cleanup ran before that re-run, and runs once more on dispose.
    expect(cleanup).toHaveBeenCalledTimes(1);
    rx.dispose();
    expect(cleanup).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  // The owner was claimed after the run rather than in its finally, so an effect that
  // threw on its first run kept its dependencies and re-ran but belonged to nobody: an
  // effect dispose could not reach, whose retry then fixed its owner as null for good.
  test("an effect whose first run throws should still be disposable.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const effect = vi.fn((d) => {
      if (d.n === 0) throw new Error("boom");
    });
    const rx = reactive().state("n", 0).effect(effect);
    const d = rx.scope();

    expect(effect).toHaveBeenCalledTimes(1);

    rx.dispose();
    d.n = 1;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(1);
    error.mockRestore();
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

  // Disposing cleared the owner but left it linked, so a parent that outlives the
  // children it creates collected a spent owner node for each one.
  test("should leave nothing of a disposed component on the component that made it.", () => {
    const parent = reactive().state("n", 0);
    const cleanup = vi.fn();

    parent.view((d) => {
      for (let i = 0; i < 5; i++) {
        const child = reactive()
          .state("m", i)
          .effect((c) => (c.m, cleanup));
        child.scope();
        child.dispose();
      }
      return html`<div>${() => d.n}</div>`;
    });

    expect(cleanup).toHaveBeenCalledTimes(5);
    // Only the view's own binding region is left.
    expect(parent._owner.children).toHaveLength(1);
  });

  // Detaching a sibling splices the list the teardown is walking, so whatever had shifted
  // into the gap was skipped: never torn down, and still tracked.
  test("should dispose every child when one cleanup disposes another.", () => {
    const ran = [];
    const parent = reactive().state("n", 0);
    const kids = [];

    parent.view((d) => {
      for (const name of ["a", "b", "c", "d"]) {
        const kid = reactive()
          .state("m", 1)
          .effect((s) => {
            s.m;
            return () => {
              ran.push(name);
              if (name === "c") kids[0].dispose(); // A sibling already torn down.
            };
          });
        kid.scope();
        kids.push(kid);
      }
      return html`<div>${() => d.n}</div>`;
    });

    parent.dispose();
    expect(ran.sort()).toEqual(["a", "b", "c", "d"]);
    for (const kid of kids) expect(kid._owner.effects).toHaveLength(0);
  });

  // Detaching must not cost a child the teardown it gets from its parent.
  test("should still dispose a child the parent outlives it by.", () => {
    const cleanup = vi.fn();
    const parent = reactive().state("n", 0);

    parent.view((d) => {
      reactive()
        .state("m", 1)
        .effect((c) => (c.m, cleanup))
        .scope();
      return html`<div>${() => d.n}</div>`;
    });

    expect(cleanup).not.toHaveBeenCalled();
    parent.dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  // The definitions are read once, so one added afterwards was never seen: the state
  // became a plain property of the scope and the effect never ran.
  test("should reject a declaration added after the scope is built.", () => {
    const rx = reactive().state("a", 1);
    rx.scope();

    expect(() => rx.state("b", 2)).toThrow(/already materialized/);
    expect(() => rx.computed("c", () => 3)).toThrow(/already materialized/);
    expect(() => rx.effect(() => {})).toThrow(/already materialized/);

    // Disposing is reported as disposing, which is the more useful of the two.
    rx.dispose();
    expect(() => rx.state("b", 2)).toThrow(/has been disposed/);
  });

  test("should leave dispose usable as a state name.", () => {
    const d = reactive().state("dispose", 1).state("scope", 2).state("view", 3).scope();
    expect(d.dispose).toBe(1);
    expect(d.scope).toBe(2);
    expect(d.view).toBe(3);
  });
});
