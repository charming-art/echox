import {describe, expect, test, vi} from "vitest";
import {html, svg} from "../src/index.js";

// A complete attribute map, so a test fails on an attribute that should not be there as
// well as on one with the wrong value — the one thing a file snapshot was good at.
const attrs = (node) => Object.fromEntries(node.getAttributeNames().map((name) => [name, node.getAttribute(name)]));

const tags = (node) => Array.from(node.children, (child) => child.tagName);

const texts = (root, selector) => Array.from(root.querySelectorAll(selector), (node) => node.textContent.trim());

const values = (root, selector, name) => Array.from(root.querySelectorAll(selector), (node) => node.getAttribute(name));

describe("template events", () => {
  test("should add a listener, passing the event and node.", () => {
    const click = vi.fn();
    const root = svg`<svg ${{onclick: click}} />`;
    const event = new Event("click");
    root.dispatchEvent(event);
    expect(click).toHaveBeenCalledWith(event, root, undefined, undefined, undefined);
  });

  // attr accepted an "On" prefix that applyAttributes did not, so this took the binding
  // path: called once during render, with its return value registered as the listener.
  test("should register a listener however the prefix is capitalized.", () => {
    for (const key of ["onclick", "onClick", "Onclick", "OnClick"]) {
      const click = vi.fn();
      const node = html`<button ${{[key]: click}} />`;
      expect(click, key).not.toHaveBeenCalled();
      node.click();
      expect(click, key).toHaveBeenCalledTimes(1);
    }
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

describe("template attributes", () => {
  test("should set attributes and styles from one interpolated object.", () => {
    const root = svg`<svg ${{width: 100, height: 200, style_font_size: "100px", style_stroke_width: 2}} />`;
    expect(attrs(root)).toEqual({width: "100", height: "200", style: "font-size: 100px; stroke-width: 2;"});
  });

  test("should write a style_ or style- key into the style attribute.", () => {
    const root = svg`<svg ${{style_font_size: "100px", "style-stroke-width": 2}} />`;
    expect(attrs(root)).toEqual({style: "font-size: 100px; stroke-width: 2;"});
  });

  test("should accept a kebab-case attribute in either snake_case or kebab-case.", () => {
    const expected = {"font-size": "100", "stroke-width": "2"};
    expect(attrs(svg`<svg ${{font_size: 100, stroke_width: 2}} />`)).toEqual(expected);
    expect(attrs(svg`<svg ${{"font-size": 100, "stroke-width": 2}} />`)).toEqual(expected);
  });

  test("should evaluate a function attribute value.", () => {
    expect(attrs(svg`<svg ${{width: () => 100, height: () => 200}} />`)).toEqual({width: "100", height: "200"});
  });

  // Where the element has a matching property, the property is set rather than the
  // attribute — which is why hidden reflects as an empty attribute while the keys a div
  // has no property for fall through to setAttribute, lowercased on the way in.
  test("should prefer a property over an attribute where the element has one.", () => {
    const root = html`<div
      ${{
        className: "hello",
        hidden: true,
        title: "hello",
        alt: "hello",
        placeholder: "hello",
        disabled: true,
        checked: true,
        selected: true,
        readOnly: true,
        href: "https://charmingjs.org",
        src: "https://charmingjs.org",
      }}
    />`;

    expect(attrs(root)).toEqual({
      class: "hello",
      hidden: "",
      title: "hello",
      alt: "hello",
      placeholder: "hello",
      disabled: "true",
      checked: "true",
      selected: "true",
      readonly: "true",
      href: "https://charmingjs.org",
      src: "https://charmingjs.org",
    });
  });
});

describe("template interpolation", () => {
  test("should coerce non-node values to text.", () => {
    expect(html`<span>${"hello"}</span>`.textContent).toBe("hello");
    expect(html`<span>${42}</span>`.textContent).toBe("42");
    expect(html`<span>${{text: "world"}}</span>`.textContent).toBe("[object Object]");
  });

  test("should render static markup, elements and text alike.", () => {
    const root = svg`<svg><g /><g><text>hello</text></g></svg>`;
    expect(tags(root)).toEqual(["g", "g"]);
    expect(root.querySelector("g > text").textContent).toBe("hello");
  });

  test("should insert an array of nodes, flattening nested arrays.", () => {
    const circles = () => [1, 2, 3].map((d) => svg`<circle ${{r: d}} />`);
    expect(values(svg`<svg>${circles()}</svg>`, "circle", "r")).toEqual(["1", "2", "3"]);
    expect(values(svg`<svg>${[circles()]}</svg>`, "circle", "r")).toEqual(["1", "2", "3"]);
  });

  // Braces that are not an interpolation are text, even ones that look like an object.
  test("should leave literal braces in the markup as text.", () => {
    const root = html`<div>hello<span>world</span>{key: "foo"}</div>`;
    expect(root.querySelector("span").textContent).toBe("world");
    expect(root.textContent).toContain('{key: "foo"}');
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

  // The returned node used to be cloned again on the way out, because applyChildren had
  // already made the call, so a per-datum listener was left behind on the discarded copy.
  test("should keep a listener on a node a function child returned per datum.", () => {
    const click = vi.fn();
    const root = html`<ul>
      <li ${{data: [1, 2]}}>${(d) => html`<b ${{onclick: click}}>${d}</b>`}</li>
    </ul>`;

    const bolds = root.querySelectorAll("b");
    expect(bolds).toHaveLength(2);
    expect(Array.from(bolds, (b) => b.textContent)).toEqual(["1", "2"]);

    bolds[0].click();
    bolds[1].click();
    expect(click).toHaveBeenCalledTimes(2);
  });

  // A function in an array used to reach the DOM as its own source text outside a join.
  test("should call a function nested in an array child.", () => {
    expect(html`<div>${[() => "a", () => "b"]}</div>`.textContent).toBe("ab");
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

  test("should return null for an empty template.", () => {
    expect(svg``).toBe(null);
    expect(html``).toBe(null);
  });

  test("should return a text node for markup that is only text.", () => {
    const node = svg`1`;
    expect(node.nodeType).toBe(Node.TEXT_NODE);
    expect(node.data).toBe("1");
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
    // Appended to an unquoted value, which reported the wrong mistake.
    expect(() => html`<p class="a${"x"}">hi</p>`).toThrow(/attribute value/);
    // Whitespace is legal between "=" and the value, and used to end a value that had not
    // started, so the marker reached the DOM as class="::1::".
    // prettier-ignore
    expect(() => html`<p class= ${"x"}>hi</p>`).toThrow(/attribute value/);
  });

  // A marker in a comment is read as a nested comment, which cannot nest: the marker and
  // the rest of the comment both came out as text.
  test("should reject interpolating inside a comment.", () => {
    expect(() => html`<div><!-- ${"x"} --></div>`).toThrow(/inside a comment/);
    const node = html`<div><!-- hi --><i>a</i></div>`;
    expect(node.innerHTML).toBe("<!-- hi --><i>a</i>");
  });

  // Nothing about a tag name is dynamic, and a marker there is read as an attribute name,
  // so the tag used to come out named after the interpolation.
  test("should reject interpolating a tag name.", () => {
    expect(() => html`<${"div"}>hi</div>`).toThrow(/tag name/);
    expect(() => html`<div>hi</${"div"}>`).toThrow(/tag name/);
  });

  test("should accept an attribute object straight after a quoted value.", () => {
    const node = html`<p id="a" ${{class: "b"}}>hi</p>`;
    expect(node.id).toBe("a");
    expect(node.className).toBe("b");
  });

  // Inside <svg> the markup is foreign content, where <title> is an ordinary element
  // rather than raw text, so a marker in one was rejected for no reason.
  test("should allow a child of an SVG title, which is not raw text.", () => {
    const node = svg`<g><title>${"hello"}</title></g>`;
    const title = node.querySelector("title");
    expect(title.textContent).toBe("hello");
    expect(title.namespaceURI).toBe("http://www.w3.org/2000/svg");
  });

  // A self-closing raw-text tag has no content to close, so the scanner stayed in raw
  // text for the rest of the template and swallowed every marker after it.
  test("should not read a self-closing tag as opening raw text.", () => {
    const node = svg`<g><title /><circle ${{r: 1}} /></g>`;
    expect(node.querySelector("circle").getAttribute("r")).toBe("1");
  });

  // A non-object in a tag used to be dropped without a word, unlike every other misuse.
  test("should reject a non-object interpolation in a tag.", () => {
    expect(() => html`<div ${"oops"} />`).toThrow(/object of attributes/);
    expect(() => html`<div ${[1, 2]} />`).toThrow(/object of attributes/);
  });

  test("should let a falsy interpolation in a tag add nothing.", () => {
    const on = false;
    const node = html`<div ${{id: "x"}} ${on && {class: "active"}} />`;
    expect(node.id).toBe("x");
    expect(node.hasAttribute("class")).toBe(false);
    // Only null, undefined and false used to pass, so the common length guard threw.
    const items = [];
    const label = "";
    expect(html`<div ${items.length && {class: "x"}} />`.hasAttribute("class")).toBe(false);
    expect(html`<div ${label && {class: "x"}} />`.hasAttribute("class")).toBe(false);
    expect(html`<div ${null} />`.getAttributeNames()).toEqual([]);
  });

  test("should reject interpolating inside raw text.", () => {
    expect(
      () =>
        html`<style>
          ${"x"}
        </style>`,
    ).toThrow(/<style>/);
    expect(() => html`<textarea>${"x"}</textarea>`).toThrow(/<textarea>/);
    expect(() => html`<title>${"x"}</title>`).toThrow(/<title>/);
  });

  // Outside foreign content the parser ignores the slash on a non-void element, so the
  // element swallows the rest of the markup. Reading it as closed turned a clear error
  // into a <textarea> whose value was the remaining markup, interpolation dropped.
  test("should reject interpolating after a self-closing raw-text tag in HTML.", () => {
    expect(
      () =>
        html`<div><textarea /></div>
          <p>${"x"}</p>`,
    ).toThrow(/<textarea>/);
    expect(() => html`<div><title /><i ${{id: "a"}}></i></div>`).toThrow(/<title>/);
  });

  // A "<" with no name after it is text, but it used to leave the scanner inside a tag,
  // so a later interpolation was emitted as an attribute marker and rendered as "::1::".
  test("should treat a bare < in text as text.", () => {
    expect(html`<p>a < b ${"x"}</p>`.textContent).toBe("a < b x");
    expect(html`<p>${"x"} and 5 < 10</p>`.textContent).toBe("x and 5 < 10");
  });

  // Our own markers are always terminated, so only something shaped like one with a bad
  // index is a mistake. A comment that merely opens with "::" is just a comment.
  test("should leave a static comment that starts with :: alone.", () => {
    const node = html`<div><!-- ::todo --><b>x</b></div>`;
    expect(node.querySelector("b").textContent).toBe("x");
  });

  test("should reject something shaped like a marker with more after it.", () => {
    expect(() => html`<div><!--::1:: and more--></div>`).toThrow(/malformed interpolation/);
  });

  // An index with no interpolation behind it stood for nothing, so the site was applied
  // with undefined and silently deleted the comment it came from.
  test("should reject a marker whose index has no interpolation.", () => {
    expect(() => html`<p><!--::9::--></p>`).toThrow(/malformed interpolation "::9::"/);
    expect(() => html`<p><!--::0::--></p>`).toThrow(/malformed interpolation "::0::"/);
    expect(() => html`<p ::9::></p>`).toThrow(/malformed interpolation "::9::"/);
    // One interpolation, so ::1:: is in range and ::2:: is not.
    expect(() => html`<p>${"a"}<!--::2::--></p>`).toThrow(/malformed interpolation "::2::"/);
  });

  // The parser drops attributes on a closing tag, so the object went with them: the one
  // misplaced interpolation that said nothing at all.
  test("should reject interpolating in a closing tag.", () => {
    expect(() => html`<p>hi</p ${{class: "a"}}>`).toThrow(/closing tag/);
    expect(() => svg`<g>hi</g ${{class: "a"}}>`).toThrow(/closing tag/);
    // Leaving raw text skipped past the "</", so these end tags were never read as tags
    // and an interpolation among their attributes was neither applied nor reported.
    expect(() => html`<style>a</style ${{class: "x"}}>`).toThrow(/closing tag/);
    expect(() => html`<title>a</title class=${"x"}>`).toThrow(/closing tag/);
  });

  // The dialect was fixed per tag function, so HTML's rules were applied inside an <svg>,
  // where the parser is in foreign content: a <title /> there trapped the scanner in raw
  // text and every interpolation after it was reported as being inside a <title>.
  test("should read an <svg> subtree of an HTML template by SVG rules.", () => {
    const node = html`<div>
      <svg><title /></svg><span>${"hi"}</span>
    </div>`;
    expect(node.querySelector("span").textContent).toBe("hi");
    // <title> and <textarea> are ordinary elements in foreign content, so a marker in one
    // is a child like any other.
    expect(
      html`<div>
        <svg><title>${"t"}</title></svg>
      </div>`.querySelector("title").textContent,
    ).toBe("t");
    // <script> and <style> are raw text in both dialects.
    expect(
      () =>
        html`<div>
          <svg>
            <style>
              ${"x"}
            </style>
          </svg>
        </div>`,
    ).toThrow(/inside <style>/);
    expect(
      () =>
        html`<div>
          <svg>
            <script>
              ${"x"};
            </script>
          </svg>
        </div>`,
    ).toThrow(/inside <script>/);
  });

  test("should return to HTML rules where foreign content ends.", () => {
    // After the subtree closes, however it closed: in HTML the parser honours the slash on
    // <svg> itself, since the element is foreign content.
    expect(
      () =>
        html`<div>
          <svg><circle /></svg><textarea>${"x"}</textarea>
        </div>`,
    ).toThrow(/inside <textarea>/);
    expect(() => html`<div><svg /><textarea>${"x"}</textarea></div>`).toThrow(/inside <textarea>/);
    // And inside an integration point, whose children the parser parses as HTML again.
    expect(
      () =>
        html`<div>
          <svg>
            <foreignObject><textarea>${"x"}</textarea></foreignObject>
          </svg>
        </div>`,
    ).toThrow(/inside <textarea>/);
    // Even when an <svg> of its own opened and closed in between.
    expect(
      () =>
        html`<svg>
          <foreignObject
            ><svg><circle /></svg><textarea>${"x"}</textarea></foreignObject
          >
        </svg>`,
    ).toThrow(/inside <textarea>/);
    // A child marker is still a child marker there.
    expect(svg`<foreignObject><div>${"x"}</div></foreignObject>`.querySelector("div").textContent).toBe("x");
  });

  // SVG's integration points and MathML's were one set, and either was honoured in either
  // namespace: <mi> inside an <svg> switched to HTML rules, so the slash on a <title />
  // there stopped being honoured and the raw text it opened swallowed the rest.
  test("should honour each namespace's own integration points.", () => {
    // <mi> is an integration point in MathML and an unknown element in SVG; <title> is one
    // in SVG and an unknown element in MathML. In neither case is <textarea> raw text.
    expect(
      html`<svg>
        <mi><textarea>${"x"}</textarea></mi>
      </svg>`.querySelector("textarea").textContent,
    ).toBe("x");
    expect(html`<math><title><textarea>${"x"}</textarea></title></math>`.querySelector("textarea").textContent).toBe(
      "x",
    );
    // Where it is an integration point, HTML's raw text applies again.
    expect(
      () =>
        html`<math
          ><mtext><textarea>${"x"}</textarea></mtext></math
        >`,
    ).toThrow(/inside <textarea>/);
    expect(
      () =>
        html`<math
          ><annotation-xml><textarea>${"x"}</textarea></annotation-xml></math
        >`,
    ).toThrow(/inside <textarea>/);
    expect(
      () =>
        html`<div>
          <math><mi>a</mi></math
          ><textarea>${"x"}</textarea>
        </div>`,
    ).toThrow(/inside <textarea>/);
  });

  test("should honour a self-closing tag inside an unknown foreign element.", () => {
    const nodes = html`<svg>
        <mi><title /></mi>
        <circle ${{r: 5}} /></svg
      ><span>${"x"}</span>`;
    const [subtree, span] = [...nodes.childNodes].filter((n) => n.nodeType === 1);
    expect(subtree.querySelector("circle").getAttribute("r")).toBe("5");
    expect(span.textContent).toBe("x");
  });

  // The close was found by name alone, so </stylex> ended raw text that the parser keeps
  // open, and a marker after it reached the DOM as its own source text.
  test("should not let a near-miss end tag close raw text.", () => {
    expect(
      () =>
        html`<style>
          a</stylex>${"x"}
        </style>`,
    ).toThrow(/<style>/);
    expect(html`<div><title>a</titlex>b</title><i ${{id: "c"}}></i></div>`.querySelector("title").textContent).toBe(
      "a</titlex>b",
    );
  });

  test("should close raw text on every terminator the parser allows.", () => {
    const ids = (node) => node.querySelector("i").id;
    expect(
      ids(
        html`<div>
          <style>
            a</style
          ><i ${{id: "b"}}></i>
        </div>`,
      ),
    ).toBe("b");
    expect(
      ids(
        html`<div>
          <style>
            a</style
          ><i ${{id: "b"}}></i>
        </div>`,
      ),
    ).toBe("b");
    expect(
      ids(
        html`<div>
          <style>
            a</style
          ><i ${{id: "b"}}></i>
        </div>`,
      ),
    ).toBe("b");
  });

  test("should carry on after a raw-text element closes.", () => {
    const node = html`<div>
      <style>
        a</style
      ><title>b</title><i ${{id: "c"}}></i>${"kid"}
    </div>`;
    expect(node.querySelector("i").id).toBe("c");
    expect(node.textContent.replace(/\s+/g, "")).toBe("abkid");
  });

  // Reporting anything that opened with "::" and a digit rejected ordinary comments: a
  // marker of ours always carries its terminator, so only that shape is worth reporting.
  test("should leave a comment that only looks like a marker alone.", () => {
    expect(html`<p><!--::1 of 3--></p>`.innerHTML).toBe("<!--::1 of 3-->");
    expect(html`<p><!--::1--></p>`.innerHTML).toBe("<!--::1-->");
  });

  test("should not treat a > inside an attribute value as the end of a tag.", () => {
    const node = html`<div title="a>b" ${{id: "x"}}>hi</div>`;
    expect(node.id).toBe("x");
    expect(node.getAttribute("title")).toBe("a>b");
  });

  // The parse was cached on the strings array alone, which does not say which parse made
  // it, so one literal site used with both tags came back in whichever namespace was
  // parsed first.
  test("should not share a cached parse between html and svg.", () => {
    const render = (tag) => tag`<circle />`;
    expect(render(svg).namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(render(html).namespaceURI).toBe("http://www.w3.org/1999/xhtml");
    expect(render(svg).namespaceURI).toBe("http://www.w3.org/2000/svg");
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

  test("should return a fragment of clones when the join is the root.", () => {
    const root = svg`<circle ${{data: [1, 2, 3], r: (d) => d * 10, cx: (d) => d * 20, cy: 50}} />`;
    expect(root.nodeType).toBe(Node.DOCUMENT_FRAGMENT_NODE);
    expect(Array.from(root.children, attrs)).toEqual([
      {r: "10", cx: "20", cy: "50"},
      {r: "20", cx: "40", cy: "50"},
      {r: "30", cx: "60", cy: "50"},
    ]);
  });

  test("should give every clone a constant, and a function value per datum.", () => {
    const root = svg`<svg>
      <g ${{data: [1, 2, 3], transform: (d) => `translate(${d * 20}, 50)`}}><circle ${{r: 10}} /></g>
    </svg>`;

    expect(values(root, "g", "transform")).toEqual(["translate(20, 50)", "translate(40, 50)", "translate(60, 50)"]);
    expect(values(root, "circle", "r")).toEqual(["10", "10", "10"]);
  });

  test("should clone a static subtree, elements and text alike, once per datum.", () => {
    expect(texts(svg`<svg><g ${{data: [1, 2, 3]}}>hello</g></svg>`, "g")).toEqual(["hello", "hello", "hello"]);
  });

  test("should clone an element whose only option is data.", () => {
    expect(tags(svg`<svg><g ${{data: [1, 2, 3]}} /></svg>`)).toEqual(["g", "g", "g"]);
  });

  test("should set textContent per datum.", () => {
    const root = html`<div><span ${{data: [1, 2, 3], textContent: (d, i) => `${i}-${d}`}}></span></div>`;
    expect(texts(root, "span")).toEqual(["0-1", "1-2", "2-3"]);
  });

  test("should evaluate a function child once per datum.", () => {
    const root = svg`<g ${{data: [0, 1, 2]}}>${(d, i, data) => svg`<circle ${{r: d + i + data.length}} />`}</g>`;
    expect(values(root, "circle", "r")).toEqual(["3", "5", "7"]);
  });

  // A descendant reads the join's datum even through a static element in between.
  test("should give a nested static element the ancestor datum.", () => {
    const root = svg`<svg><g ${{data: [1, 2, 3]}}><g><circle ${{cx: (d) => d * 20}} /></g></g></svg>`;
    expect(values(root, "circle", "cx")).toEqual(["20", "40", "60"]);
  });

  // An inner join replaces the context, so the circle reads the inner datum, not the outer.
  test("should give a nested join its own datum.", () => {
    const root = svg`<svg><g ${{data: [1, 2]}}><g ${{data: [4, 5]}}><circle ${{cx: (d) => d * 5}} /></g></g></svg>`;
    expect(root.querySelectorAll("g")).toHaveLength(6);
    expect(values(root, "circle", "cx")).toEqual(["20", "25", "20", "25"]);
  });

  test("should take a nested join's data from the outer datum.", () => {
    const root = svg`<svg>
      <g ${{data: [1, 2, 3]}}>
        <g ${{data: (d) => Array.from({length: d}, (_, i) => i)}}><circle ${{cx: (d) => d * 5}} /></g>
      </g>
    </svg>`;

    expect(Array.from(root.children, (g) => g.querySelectorAll("circle").length)).toEqual([1, 2, 3]);
    expect(values(root, "circle", "cx")).toEqual(["0", "0", "5", "0", "5", "10"]);
  });

  test("should render a table from nested joins.", () => {
    const table = [
      [11975, 5871],
      [1951, 10048],
    ];

    const root = html`<table>
      <tbody>
        <tr ${{data: table}}>
          <td ${{data: (d) => d, textContent: (d) => d}}></td>
        </tr>
      </tbody>
    </table>`;

    expect(Array.from(root.querySelectorAll("tr"), (row) => texts(row, "td"))).toEqual([
      ["11975", "5871"],
      ["1951", "10048"],
    ]);
  });

  test("should reject data that is not array-like.", () => {
    expect(() => html`<div ${{data: 5}} />`).toThrow(/must be an array/);
    // A string has a numeric length, and rendered one clone per character.
    expect(() => html`<div ${{data: "abc"}} />`).toThrow(/must be an array/);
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
