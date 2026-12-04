import {describe, expect, test, vi} from "vitest";
import {html, svg} from "../src/index.js";

describe("template events", () => {
  test("should add a listener, passing the event and node.", () => {
    const click = vi.fn();
    const root = svg`<svg ${{onclick: click}} />`;
    const event = new Event("click");
    root.dispatchEvent(event);
    expect(click).toHaveBeenCalledWith(event, root, undefined, undefined, undefined);
  });

  test("should pass the datum to a data-driven listener.", () => {
    const click = vi.fn();
    const root = svg`<svg ${{data: [1, 2, 3], onclick: click}} />`;
    const node = root.children[0];
    const event = new Event("click");
    node.dispatchEvent(event);
    expect(click).toHaveBeenCalledWith(event, node, 1, 0, [1, 2, 3]);
  });
});

describe("template interpolation", () => {
  test("should coerce non-node values to text.", () => {
    expect(html`<span>${"hello"}</span>`.textContent).toBe("hello");
    expect(html`<span>${42}</span>`.textContent).toBe("42");
  });

  test("should insert a node by reference when there is no data context.", () => {
    const span = document.createElement("span");
    const root = html`<div>${span}</div>`;
    expect(root.firstChild).toBe(span);
  });

  test("should clone a node once per datum under a data context.", () => {
    const circle = svg`<circle ${{r: 10}} />`;
    const root = svg`<svg><g ${{data: [1, 2, 3]}}>${circle}</g></svg>`;
    const circles = root.querySelectorAll("circle");
    expect(circles).toHaveLength(3);
    expect(circles[0]).not.toBe(circles[1]);
  });

  test("should keep 0 but drop null, undefined and false.", () => {
    expect(html`<div>${[0, null, undefined, false, "x"]}</div>`.textContent).toBe("0x");
  });

  // Previously the marker only matched when it was the whole trimmed text, so this
  // rendered the literal "::1" instead of the value.
  test("should interpolate a marker embedded in surrounding text.", () => {
    expect(html`<span>Count: ${5} items</span>`.textContent).toBe("Count: 5 items");
  });

  test("should interpolate two markers in one text node.", () => {
    expect(html`<p>${"a"} and ${"b"}</p>`.textContent).toBe("a and b");
  });

  test("should interpolate adjacent markers.", () => {
    expect(html`<p>${"a"}${"b"}</p>`.textContent).toBe("ab");
  });

  // Previously "::" + 1 + "0" parsed as index 10, erasing both the value and the digit.
  test("should interpolate a marker followed by a digit.", () => {
    expect(html`<p>${"a"}0</p>`.textContent).toBe("a0");
  });

  // Previously the raw strings were used, so a two-character escape reached the DOM as
  // a backslash and a letter.
  test("should render escape sequences, not their source.", () => {
    // prettier-ignore
    const node = html`<p>a\tb</p>`;
    expect(node.textContent).toBe("a\tb");
    expect(node.textContent).toHaveLength(3);
  });
});

describe("template parsing", () => {
  test("should preserve a bare <tr>, which innerHTML would foster-parent away.", () => {
    const row = html`<tr>
      <td>1</td>
    </tr>`;
    expect(row.tagName).toBe("TR");
    expect(row.querySelector("td").textContent).toBe("1");
  });

  test("should return a lone node without a phantom parent.", () => {
    expect(html`<div>x</div>`.parentNode).toBe(null);
  });

  test("should return a fragment for multiple roots.", () => {
    const root = html`<p>a</p>
      <p>b</p>`;
    expect(root.querySelectorAll("p")).toHaveLength(2);
  });

  test("should reject interpolating an attribute value.", () => {
    expect(() => html`<p class="${"x"}">hi</p>`).toThrow(/attribute value/);
    expect(() => html`<p class=${"x"}>hi</p>`).toThrow(/attribute value/);
  });

  test("should reject interpolating inside raw text.", () => {
    expect(
      () =>
        html`<style>
          ${"x"}
        </style>`,
    ).toThrow(/<style>/);
    expect(() => html`<textarea>${"x"}</textarea>`).toThrow(/<textarea>/);
  });

  test("should not treat a > inside an attribute value as the end of a tag.", () => {
    const node = html`<div title="a>b" ${{id: "x"}}>hi</div>`;
    expect(node.id).toBe("x");
    expect(node.getAttribute("title")).toBe("a>b");
  });

  test("should give each render of one literal site independent nodes.", () => {
    const render = () => html`<div><span>x</span></div>`;
    const a = render();
    const b = render();
    expect(a).not.toBe(b);
    expect(a.firstChild).not.toBe(b.firstChild);
    a.firstChild.textContent = "changed";
    expect(b.firstChild.textContent).toBe("x");
  });
});

describe("template data joins", () => {
  test("should accept a data function outside any data context.", () => {
    const root = html`<div ${{data: () => [1, 2], textContent: (d) => d}} />`;
    expect(root.querySelectorAll("div")).toHaveLength(2);
    expect(root.textContent).toBe("12");
  });

  test("should reject data that is not array-like.", () => {
    expect(() => html`<div ${{data: 5}} />`).toThrow(/must be an array/);
  });

  // Previously an empty join on a last child left the walker inside the blueprint,
  // crashing or running callbacks on nodes about to be removed.
  test("should render nothing for an empty array, even as a last child.", () => {
    const callback = vi.fn((d) => `X${d}`);
    const root = html`<div>
      <span ${{data: []}}><b ${{textContent: callback}}></b></span>
    </div>`;
    expect(root.querySelector("span")).toBe(null);
    expect(root.querySelector("b")).toBe(null);
    expect(callback).not.toHaveBeenCalled();
  });

  // Previously the first clone shipped a raw ::1 attribute and lost its class.
  test("should merge several option objects on one element before cloning.", () => {
    const root = html`<ul>
      <li ${{class: "c"}} ${{data: [1, 2], textContent: (d) => d}}></li>
    </ul>`;
    const items = root.querySelectorAll("li");
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item.className).toBe("c");
      expect(item.getAttributeNames()).toEqual(["class"]);
    }
    expect(items[0].textContent).toBe("1");
    expect(items[1].textContent).toBe("2");
  });

  test("should pass (d, i, data, node) to every callback.", () => {
    const callback = vi.fn(() => "v");
    html`<div ${{data: ["a"], title: callback}} />`;
    expect(callback).toHaveBeenCalledWith("a", 0, ["a"], expect.anything());
  });

  test("should pass undefined datum fields outside a data context.", () => {
    const callback = vi.fn(() => "v");
    html`<div ${{title: callback}} />`;
    expect(callback).toHaveBeenCalledWith(undefined, undefined, undefined, expect.anything());
  });
});
