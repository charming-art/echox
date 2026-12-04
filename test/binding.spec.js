import {describe, expect, test, vi} from "vitest";
import {reactive, html, svg} from "../src/index.js";
import {sleep} from "./sleep.js";

// Renders a view and hands back both the node and its scope, so a test can write state
// and then assert on the DOM.
function mount(build) {
  let scope;
  const node = build((d) => (scope = d));
  return [node, scope];
}

const tags = (node) => Array.from(node.children).map((child) => child.tagName.toLowerCase());

const text = (node) => node.textContent.replace(/\s+/g, " ").trim();

describe("reactive attributes", () => {
  test("should update an attribute when its state changes.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("name", "John")
        .view((d) => (capture(d), html`<div ${{id: () => d.name}} />`)),
    );

    expect(node.id).toBe("John");
    d.name = "Doe";
    await sleep(0);
    expect(node.id).toBe("Doe");
  });

  test("should update a property binding.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("on", false)
        .view((d) => (capture(d), html`<input ${{type: "checkbox", checked: () => d.on}} />`)),
    );

    expect(node.checked).toBe(false);
    d.on = true;
    await sleep(0);
    expect(node.checked).toBe(true);
  });

  test("should update a style binding.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("color", "red")
        .view((d) => (capture(d), html`<div ${{style_color: () => d.color}} />`)),
    );

    expect(node.style.color).toBe("red");
    d.color = "blue";
    await sleep(0);
    expect(node.style.color).toBe("blue");
  });

  test("should not re-apply an attribute when the value is unchanged.", async () => {
    const binding = vi.fn((d) => d.name);
    const [, d] = mount((capture) =>
      reactive()
        .state("name", "John")
        .view((d) => (capture(d), html`<div ${{id: () => binding(d)}} />`)),
    );

    expect(binding).toHaveBeenCalledTimes(1);
    d.name = "John";
    await sleep(0);
    expect(binding).toHaveBeenCalledTimes(1);
  });
});

describe("reactive text", () => {
  test("should update a marker embedded in surrounding text.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("count", 0)
        .view((d) => (capture(d), html`<span>Count: ${() => d.count} items</span>`)),
    );

    expect(text(node)).toBe("Count: 0 items");
    d.count = 7;
    await sleep(0);
    expect(text(node)).toBe("Count: 7 items");
  });

  test("should update two markers in one text node independently.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("a", 1)
        .state("b", 2)
        .view((d) => (capture(d), html`<p>${() => d.a} and ${() => d.b}</p>`)),
    );

    expect(text(node)).toBe("1 and 2");
    d.b = 9;
    await sleep(0);
    expect(text(node)).toBe("1 and 9");
    d.a = 8;
    await sleep(0);
    expect(text(node)).toBe("8 and 9");
  });

  test("should swap a node for nothing and keep sibling order.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("show", true)
        .view((d) => (capture(d), html`<div><i>a</i>${() => (d.show ? html`<b>x</b>` : null)}<u>z</u></div>`)),
    );

    expect(tags(node)).toEqual(["i", "b", "u"]);
    d.show = false;
    await sleep(0);
    expect(tags(node)).toEqual(["i", "u"]);
    d.show = true;
    await sleep(0);
    expect(tags(node)).toEqual(["i", "b", "u"]);
  });

  // Inserting a fragment empties it, so the binding used to hold a fragment it could not
  // remove, and the next update died inside the flush microtask.
  test("should keep updating a child that returns several roots.", async () => {
    const d = reactive().state("n", 0).scope();
    const node = html`<div>${() => html`<i>${d.n}</i><u>${d.n}</u>`}</div>`;

    expect(text(node)).toBe("00");

    d.n = 1;
    await sleep(0);
    expect(node.querySelectorAll("i")).toHaveLength(1);
    expect(text(node)).toBe("11");

    d.n = 2;
    await sleep(0);
    expect(text(node)).toBe("22");
  });

  test("should update a list of nodes as it grows and shrinks.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("items", [1, 2])
        .view((d) => (capture(d), html`<div>${() => d.items.map((i) => html`<span>${i}</span>`)}</div>`)),
    );

    expect(text(node)).toBe("12");
    d.items = [3, 4, 5];
    await sleep(0);
    expect(text(node)).toBe("345");
    d.items = [6];
    await sleep(0);
    expect(text(node)).toBe("6");
    d.items = [];
    await sleep(0);
    expect(text(node)).toBe("");
  });

  // The anchor a binding re-renders against is an implementation detail, so it must not
  // show the internal marker in the rendered markup.
  test("should not leave the marker text in the anchor it keeps.", () => {
    const [node] = mount((capture) =>
      reactive()
        .state("count", 0)
        .view((d) => (capture(d), html`<span>${() => d.count}</span>`)),
    );

    expect(node.outerHTML).toBe("<span>0<!----></span>");
  });

  // Tearing the branch down before building its replacement left the old nodes mounted
  // with their bindings already disposed, so the surviving DOM froze.
  test("should keep the branch it has live when a child binding throws.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = reactive().state("fail", false).state("n", 1).scope();
    const node = html`<div>
      ${() => {
        if (d.fail) throw new Error("boom");
        return html`<i>${() => d.n}</i>`;
      }}
    </div>`;

    expect(text(node)).toBe("1");

    d.fail = true;
    await sleep(0);
    expect(error).toHaveBeenCalled();

    // The branch is still mounted, so its bindings must still be running.
    d.n = 2;
    await sleep(0);
    expect(text(node)).toBe("2");
    error.mockRestore();
  });
});

describe("reactive data joins", () => {
  test("should re-join when the data changes.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("items", ["a", "b"])
        .view(
          (d) => (
            capture(d),
            html`<ul>
              <li ${{data: () => d.items, textContent: (v) => v}}></li>
            </ul>`
          ),
        ),
    );

    expect(Array.from(node.querySelectorAll("li"), (li) => li.textContent)).toEqual(["a", "b"]);

    d.items = ["x", "y", "z"];
    await sleep(0);
    expect(Array.from(node.querySelectorAll("li"), (li) => li.textContent)).toEqual(["x", "y", "z"]);

    d.items = ["only"];
    await sleep(0);
    expect(Array.from(node.querySelectorAll("li"), (li) => li.textContent)).toEqual(["only"]);
  });

  test("should render nothing for an empty array and recover when refilled.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("items", [1, 2])
        .view(
          (d) => (
            capture(d),
            html`<ul>
              <li ${{data: () => d.items, textContent: (v) => v}}></li>
            </ul>`
          ),
        ),
    );

    d.items = [];
    await sleep(0);
    expect(node.querySelectorAll("li")).toHaveLength(0);

    d.items = [9];
    await sleep(0);
    expect(Array.from(node.querySelectorAll("li"), (li) => li.textContent)).toEqual(["9"]);
  });

  test("should keep the join in place among its siblings.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("items", [1])
        .view((d) => (capture(d), html`<div><i>a</i><b ${{data: () => d.items}}></b><u>z</u></div>`)),
    );

    expect(tags(node)).toEqual(["i", "b", "u"]);
    d.items = [1, 2];
    await sleep(0);
    expect(tags(node)).toEqual(["i", "b", "b", "u"]);
    d.items = [];
    await sleep(0);
    expect(tags(node)).toEqual(["i", "u"]);
  });

  // A callback taking the datum can read state too, so each datum updates on its own.
  test("should update a data callback that also reads state.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("scale", 1)
        .view((d) => (capture(d), svg`<svg><circle ${{data: [1, 2, 3], r: (v) => v * d.scale}}></circle></svg>`)),
    );

    expect(Array.from(node.querySelectorAll("circle"), (c) => c.getAttribute("r"))).toEqual(["1", "2", "3"]);

    d.scale = 10;
    await sleep(0);
    expect(Array.from(node.querySelectorAll("circle"), (c) => c.getAttribute("r"))).toEqual(["10", "20", "30"]);
  });

  test("should support a nested join whose data comes from the outer datum.", async () => {
    const [node, d] = mount((capture) =>
      reactive()
        .state("rows", [2, 3])
        .view(
          (d) => (
            capture(d),
            html`<table>
              <tbody>
                <tr ${{data: () => d.rows}}>
                  <td ${{data: (row) => Array.from({length: row}, (_, i) => i)}}></td>
                </tr>
              </tbody>
            </table>`
          ),
        ),
    );

    expect(node.querySelectorAll("tr")).toHaveLength(2);
    expect(node.querySelectorAll("tr")[0].querySelectorAll("td")).toHaveLength(2);
    expect(node.querySelectorAll("tr")[1].querySelectorAll("td")).toHaveLength(3);

    d.rows = [1];
    await sleep(0);
    expect(node.querySelectorAll("tr")).toHaveLength(1);
    expect(node.querySelectorAll("td")).toHaveLength(1);
  });

  // Each clone gets its own tracked bindings, so a re-join has to dispose the ones
  // belonging to clones it removed, or stale effects would keep firing forever.
  test("should stop updating clones a re-join has replaced.", async () => {
    const binding = vi.fn((v) => v);
    const [, d] = mount((capture) =>
      reactive()
        .state("items", [1, 2, 3])
        .state("tick", 0)
        .view(
          (d) => (
            capture(d),
            html`<ul>
              <li ${{data: () => d.items, title: (v) => `${binding(v)}-${d.tick}`}}></li>
            </ul>`
          ),
        ),
    );

    expect(binding).toHaveBeenCalledTimes(3);

    binding.mockClear();
    d.items = [1];
    await sleep(0);
    expect(binding).toHaveBeenCalledTimes(1);

    // Only the one surviving clone should respond; the three originals are gone.
    binding.mockClear();
    d.tick = 1;
    await sleep(0);
    expect(binding).toHaveBeenCalledTimes(1);
  });
});

describe("a data join that throws", () => {
  // The join cleared its owner and removed its rows before building the replacements, so
  // a datum whose binding threw swept the rendered rows away and left the region empty.
  test("should keep the rows it has when a row's binding throws.", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = reactive().state("items", [1, 2]).scope();
    const node = html`<ul>
      <li
        ${{
          data: () => d.items,
          textContent: (x) => {
            if (x === 3) throw new Error("boom");
            return x;
          },
        }}
      ></li>
    </ul>`;
    const rows = () => [...node.querySelectorAll("li")].map((li) => li.textContent);

    expect(rows()).toEqual(["1", "2"]);

    d.items = [3];
    await sleep(0);
    expect(error).toHaveBeenCalled();
    expect(rows()).toEqual(["1", "2"]);

    // And the next pass still re-joins.
    d.items = [4, 5];
    await sleep(0);
    expect(rows()).toEqual(["4", "5"]);
    error.mockRestore();
  });
});

describe("reactive events", () => {
  test("should let a listener drive a bound value.", async () => {
    const [node] = mount((capture) =>
      reactive()
        .state("count", 0)
        .view((d) => (capture(d), html`<button ${{onclick: () => d.count++}}>${() => d.count}</button>`)),
    );

    expect(text(node)).toBe("0");
    node.click();
    await sleep(0);
    expect(text(node)).toBe("1");
    node.click();
    node.click();
    await sleep(0);
    expect(text(node)).toBe("3");
  });

  test("should fire a listener once per click after state changes.", async () => {
    const click = vi.fn();
    const [node, d] = mount((capture) =>
      reactive()
        .state("count", 0)
        .view((d) => (capture(d), html`<button ${{onclick: click, title: () => d.count}} />`)),
    );

    d.count = 1;
    await sleep(0);
    node.click();
    expect(click).toHaveBeenCalledTimes(1);
  });
});
