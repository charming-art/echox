import {describe, expect, test, vi} from "vitest";
import {get, set} from "../src/attr.js";
import {html, svg} from "../src/index.js";

// set and get are internal, so give the tests the two-or-three-argument shape they read
// best with.
const attr = (node, key, ...value) => (value.length ? set(node, key, value[0]) : get(node, key));

describe("attr", () => {
  test("attr(node, key, value) should set an attribute.", () => {
    const div = document.createElement("div");
    attr(div, "class", "hello");
    attr(div, "style-color", "red");
    attr(div, "textContent", "hello");
    expect(div.getAttribute("class")).toBe("hello");
    expect(div.style.color).toBe("red");
    expect(div.textContent).toBe("hello");
  });

  test("attr(node, key, value) should set a property.", () => {
    const input = document.createElement("input");
    attr(input, "checked", true);
    expect(input.checked).toBe(true);
  });

  test("attr(node, key, value) should set innerHTML.", () => {
    const div = document.createElement("div");
    attr(div, "innerHTML", "<span>hello</span>");
    expect(div.innerHTML).toBe("<span>hello</span>");
  });

  test("attr(node, event, value) should add a listener.", () => {
    const div = document.createElement("div");
    const click = vi.fn();
    attr(div, "onclick", click);
    div.dispatchEvent(new Event("click"));
    expect(click).toHaveBeenCalledWith(expect.any(Event), div, undefined, undefined, undefined);
  });

  test("attr(node, key, null) should remove an attribute.", () => {
    const input = document.createElement("input");
    attr(input, "checked", true);
    attr(input, "class", "hello");
    attr(input, "style-color", "red");
    attr(input, "textContent", "hello");
    attr(input, "checked", null);
    attr(input, "class", null);
    attr(input, "style-color", null);
    attr(input, "textContent", null);
    expect(input.checked).toBe(false);
    expect(input.getAttribute("class")).toBe(null);
    expect(input.style.color).toBe("");
    expect(input.textContent).toBe("");
  });

  test("attr(node, event, value) should replace an existing listener.", () => {
    const div = document.createElement("div");
    const click = vi.fn();
    const click2 = vi.fn();
    attr(div, "onclick", click);
    attr(div, "onclick", click2);
    div.dispatchEvent(new Event("click"));
    expect(click).not.toHaveBeenCalled();
    expect(click2).toHaveBeenCalled();
  });

  test("attr(node, event, null) should remove a listener.", () => {
    const div = document.createElement("div");
    const click = vi.fn();
    attr(div, "onclick", click);
    attr(div, "onclick", null);
    div.dispatchEvent(new Event("click"));
    expect(click).not.toHaveBeenCalled();
  });

  // The options were not stored, and removeEventListener matches on capture, so replacing
  // or unsetting a capturing listener left the old one registered and still firing.
  test("attr(node, event, value) should replace a capturing listener.", () => {
    const div = document.createElement("div");
    const click = vi.fn();
    const click2 = vi.fn();
    attr(div, "onclick", [click, {capture: true}]);
    attr(div, "onclick", [click2, {capture: true}]);
    div.dispatchEvent(new Event("click"));
    expect(click).not.toHaveBeenCalled();
    expect(click2).toHaveBeenCalledTimes(1);

    attr(div, "onclick", null);
    div.dispatchEvent(new Event("click"));
    expect(click2).toHaveBeenCalledTimes(1);
  });

  test("attr(node, key) should get an attribute.", () => {
    const div = document.createElement("div");
    attr(div, "class", "hello");
    attr(div, "style-color", "red");
    attr(div, "textContent", "hello");
    expect(attr(div, "class")).toBe("hello");
    expect(attr(div, "style-color")).toBe("red");
    expect(attr(div, "textContent")).toBe("hello");
    expect(attr(div, "width")).toBe(null);
  });

  test("attr(node, event) should get a listener.", () => {
    const div = document.createElement("div");
    const click = vi.fn();
    attr(div, "onclick", click);
    expect(attr(div, "onclick")).toBe(click);
  });

  test("attr(node, key, value) should support snake_case event names.", () => {
    const div = document.createElement("div");
    const click = vi.fn();
    attr(div, "on_click", click);
    div.dispatchEvent(new Event("click"));
    expect(click).toHaveBeenCalled();
  });

  test("attr(node, key, value) should lowercase camelCase event names.", () => {
    const div = document.createElement("div");
    const click = vi.fn();
    attr(div, "onClick", click);
    div.dispatchEvent(new Event("click"));
    expect(click).toHaveBeenCalled();
  });

  test("attr(node, key, undefined) should remove a listener, like null.", () => {
    const div = document.createElement("div");
    attr(div, "onclick", undefined);
    expect(() => div.dispatchEvent(new Event("click"))).not.toThrow();
  });

  test("attr(node, key) should prefer the live property over a stale attribute.", () => {
    const input = html`<input value="init" />`;
    expect(attr(input, "value")).toBe("init");
    input.value = "typed";
    expect(attr(input, "value")).toBe("typed");
    expect(input.getAttribute("value")).toBe("init"); // The attribute is now stale.
  });

  test("attr(node, key) should not collide across HTML and SVG namespaces.", () => {
    const a = document.createElement("a");
    attr(a, "href", "https://example.com/");
    const svgAnchor = svg`<a />`;
    expect(() => attr(svgAnchor, "href", "#y")).not.toThrow();
    expect(attr(svgAnchor, "href")).toBe("#y");
  });
});

describe("unset values", () => {
  // A callback that returned nothing used to write the word "undefined" into the markup.
  test("set(node, key, undefined) should remove an attribute, like null.", () => {
    const node = html`<div ${{id: "x"}} />`;
    set(node, "id", undefined);
    expect(node.hasAttribute("id")).toBe(false);
  });

  test("set(node, key, false) should remove an attribute, as false skips a child.", () => {
    const node = html`<div ${{class: "a"}} />`;
    set(node, "class", false);
    expect(node.hasAttribute("class")).toBe(false);
  });

  test("set(node, key, false) should still clear a boolean property.", () => {
    const node = html`<input ${{type: "checkbox", checked: true}} />`;
    set(node, "checked", false);
    expect(node.checked).toBe(false);
  });

  // Assigning the property instead of removing the attribute wrote the string "null".
  test("set(node, key, null) should not write the word null into a string property.", () => {
    const node = html`<div ${{id: "x"}} />`;
    set(node, "id", null);
    expect(node.id).toBe("");
    expect(node.outerHTML).toBe("<div></div>");
  });

  // Clearing the property after removing the attribute used to write a value back: ""
  // coerces to 0 for a numeric property, so unsetting it created tabindex="0".
  test("set(node, key, null) should not write a number back into a reflected property.", () => {
    const node = html`<div ${{tabIndex: 3}} />`;
    set(node, "tabIndex", null);
    expect(node.outerHTML).toBe("<div></div>");

    const untouched = html`<div />`;
    set(untouched, "tabIndex", undefined);
    expect(untouched.outerHTML).toBe("<div></div>");
  });

  test("set(node, style, undefined) should remove a style property.", () => {
    const node = html`<div ${{style_color: "red"}} />`;
    set(node, "style_color", undefined);
    expect(node.style.color).toBe("");
  });

  test("a binding returning undefined should leave no attribute.", () => {
    expect(html`<div ${{class: () => undefined}} />`.outerHTML).toBe("<div></div>");
  });
});
