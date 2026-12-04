import {describe, expect, test, vi} from "vitest";
import {component, html, track} from "../src/index.js";
import {sleep} from "./sleep.js";

describe("component", () => {
  test("component().state(key, value) should define readable state.", () => {
    const d = component()
      .state("count", 0)
      .state("name", "John")
      .view((d) => d);
    expect(d.count).toBe(0);
    expect(d.name).toBe("John");
  });

  test("component().state(key, value) should be assignable.", () => {
    const d = component()
      .state("count", 0)
      .view((d) => d);
    d.count++;
    expect(d.count).toBe(1);
  });

  test("component() chain should return the builder itself.", () => {
    const s = component();
    expect(s.state("count", 0)).toBe(s);
    expect(s.computed("double", (d) => d.count * 2)).toBe(s);
    expect(s.effect(() => {})).toBe(s);
  });

  test("component().computed(key, fn) should derive state.", async () => {
    const d = component()
      .state("count", 0)
      .computed("double", (d) => d.count * 2)
      .view((d) => d);

    expect(d.double).toBe(0);
    d.count++;
    await sleep(0);
    expect(d.double).toBe(2);
  });

  test("component().computed(key, fn) should not care about definition order.", async () => {
    const d = component()
      .computed("double", (d) => d.count * 2)
      .state("count", 0)
      .view((d) => d);

    expect(d.double).toBe(0);
    d.count++;
    await sleep(0);
    expect(d.double).toBe(2);
  });

  test("component().computed(key, fn) should chain and batch to one update.", async () => {
    const triple = vi.fn((d) => d.double * 3);
    const d = component()
      .state("count", 0)
      .computed("double", (d) => d.count * 2)
      .computed("triple", triple)
      .view((d) => d);

    expect(d.triple).toBe(0);
    expect(triple).toHaveBeenCalledTimes(1);
    d.count++;
    d.count++;
    await sleep(0);
    expect(d.triple).toBe(12);
    expect(triple).toHaveBeenCalledTimes(2);
  });

  test("component().effect(fn) should run once at view, after all definitions.", () => {
    const effect = vi.fn((d) => d.count);
    component()
      .effect(effect)
      .state("count", 7)
      .view((d) => d);
    expect(effect).toHaveBeenCalledTimes(1);
    expect(effect).toHaveBeenLastCalledWith(expect.objectContaining({}));
  });

  test("component().effect(fn) should re-run when read state changes, batched.", async () => {
    const effect = vi.fn((d) => d.count);
    const d = component()
      .state("count", 0)
      .effect(effect)
      .view((d) => d);
    expect(effect).toHaveBeenCalledTimes(1);
    d.count++;
    d.count++;
    d.count++;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(2);
  });

  test("component().effect(fn) should not re-run when the value is unchanged.", async () => {
    const effect = vi.fn((d) => d.count);
    const d = component()
      .state("count", 0)
      .effect(effect)
      .view((d) => d);
    d.count = 0;
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(1);
  });

  test("component().effect(fn) should run its cleanup before each re-run.", async () => {
    const cleanup = vi.fn();
    const d = component()
      .state("count", 0)
      .effect((d) => (d.count, cleanup))
      .view((d) => d);

    expect(cleanup).toHaveBeenCalledTimes(0);
    d.count++;
    await sleep(0);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  test("component() should track new deps gained in a conditional branch.", async () => {
    const effect = vi.fn((d) => d.count > 0 && d.name);
    const d = component()
      .state("count", 0)
      .state("name", "jack")
      .effect(effect)
      .view((d) => d);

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

  test("component() should not make a self-writing effect its own dependency.", async () => {
    const effect = vi.fn((d) => d.count++);
    component()
      .state("count", 0)
      .effect(effect)
      .view((d) => d);
    await sleep(0);
    expect(effect).toHaveBeenCalledTimes(1);
  });

  test("component() should allow method names as state names.", () => {
    const d = component()
      .state("state", 1)
      .state("effect", 2)
      .state("view", 3)
      .view((d) => d);
    expect(d.state).toBe(1);
    expect(d.effect).toBe(2);
    expect(d.view).toBe(3);
  });

  test("component().view(render) should return what render returns.", () => {
    const el = document.createElement("div");
    expect(component().view(() => el)).toBe(el);
  });

  test("component().view(render) should run effect cleanups once its root is removed.", async () => {
    const cleanup = vi.fn();
    const node = component()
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

  test("component().view(render) should stop effects once its root is removed.", async () => {
    const effect = vi.fn((d) => d.count);
    let scope;
    const node = component()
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

  test("component().view(render) should not dispose a node that was never mounted.", async () => {
    const cleanup = vi.fn();
    component()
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
    const d = component()
      .state("count", 0)
      .view((d) => d);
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
    const d = component()
      .state("count", 0)
      .view((d) => d);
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
    const d = component()
      .state("count", 0)
      .view((d) => d);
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
    const d = component()
      .state("a", 0)
      .state("b", 0)
      .view((d) => d);
    track(() => (d.b = d.a + 1));
    track(() => (d.a = d.b + 1));

    d.a = 1;
    await sleep(0); // Settles instead of hanging.
    expect(error).toHaveBeenCalledWith(expect.stringContaining("circular dependency"));

    error.mockRestore();
  });
});

describe("composition", () => {
  // The documented pattern: a reusable component is a function returning the chain, so
  // each call gets its own state and composes by plain interpolation.
  function Counter({initial = 0} = {}) {
    return component()
      .state("count", initial)
      .view((d) => html`<button ${{onclick: () => d.count++}}>${() => d.count}</button>`);
  }

  test("a component should interpolate into another template.", () => {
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

  test("a stateless component should need no component().", () => {
    const Toggle = ({label}) => html`<button>${label}</button>`;
    expect(html`<div>${Toggle({label: "hi"})}</div>`.textContent).toBe("hi");
  });

  test("a child should track a parent's state through a prop getter.", async () => {
    const Label = ({text}) => html`<span>${text}</span>`;

    let scope;
    const node = component()
      .state("theme", "light")
      .view((d) => ((scope = d), html`<div>${Label({text: () => d.theme})}</div>`));

    expect(node.textContent).toBe("light");
    scope.theme = "dark";
    await sleep(0);
    expect(node.textContent).toBe("dark");
  });
});
