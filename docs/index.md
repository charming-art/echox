---
layout: doc
---

# EchoX

**EchoX** is a lightweight reactive UI framework for declarative DOM manipulation, offering a simple and efficient alternative to [React](https://react.dev/), [Vue](https://vuejs.org/), and [jQuery](https://jquery.com/), especially for small projects.

It works out of the box without the need for compilation or transpilation while still providing the following benefits:

- Fine-grained interactivity
- Readable template
- Fully TypeScript support

The philosophy for EchoX is **UI = f(DOM, Reactive)**, and [APIs](#api-index) are designed based on this.

```js
import {html, reactive} from "echox";

const [state] = reactive()
  .state("value", 0)
  .computed("double", (d) => d.value * 2)
  .effect((d) => console.log(d.value, d.double))
  .join();

const counter = html.div([
  html.button({onclick: () => state.value++}, ["👍"]),
  html.button({onclick: () => state.value--}, ["👎"]),
  html.span([() => state.double]),
]);

document.body.appendChild(counter);
```

## Functional UI Construction

EchoX provides a declarative way to building user interfaces with pure function calls, without compilation like JSX (used in React), and with full TypeScript support over string-based templates, portable and readable (used in Vue and Alpine).

A _html_ proxy object exported to build nested UI.For example, let's create a counter:

```js
html.div([
  html.button({style: "background: blue"}, ["👍"]),
  html.button({style: "background: red"}, ["👎"]),
  html.span([0]),
]);
```

Please refer to [EchoX DOM](#html) for more information.

## Native DOM Manipulation

Operates directly on the native DOM instead of relying on a virtual DOM, achieving higher performance and lower memory overhead while maintaining simplicity.

The _html_ proxy object **create native DOM directly**. This is the _DOM_ in the philosophy. For example, to create a hello world message:

```js
// The dom variable is a native DOM, not a virtual dom!!!
const dom = html.span({style: "font-size: 10"}, ["hello World"]);

// So you can directly append dom to the DOM tree!
container.appendChild(dom);
```

## Granular State Observation

Apply fine-grained state observation, allowing independently update, minimizing unnecessary DOM updates and improves performance compared to virtual DOM-based frameworks. (Similar to [SolidJS](https://www.solidjs.com/))

EchoX exports one method _reactive_ for reactivity. For example, let's make the counter interactive:

```js
const [scope] = reactive()
  .state("value", 0)
  .computed("double", (d) => d.value * 2)
  .effect((d) => console.log(d.value, d.double))
  .join();

const dom = html.div([
  html.button({onclick: () => scope.value++}, ["👍"]),
  html.button({onclick: () => scope.value--}, ["👎"]),
  html.span([() => scope.double]),
]);
```

_EchoX.reactive_ returns a reactive scope that holds the states you defined. You bind them in DOM by using functions for attributes, styles, or children so reads track dependencies. This is the _reactive_ in the philosophy.

Please refer to [EchoX Reactive](#reactive) for more information.

## Data-Driven Templates

Besides [html](#html), EchoX has data-driven tagged template literals for HTML and SVG, so data, markup and mapping stay clearly connected in one place.

```js
const svg = SVG`<svg ${{width: 200, height: 100}}>
  <circle ${{
    data: circles,
    cx: (d) => d.x,
    cy: (d) => d.y,
    r: (d) => d.r,
  }}/>
</svg>`;
```

The style is inspired by [D3.js](https://d3js.org/). D3.js excels at dynamic, data-driven DOM updates with a rich API; these templates are aimed at static, data-driven markup with a lighter template syntax. They work well for small UIs, static visualizations and generative art.

### Creating Elements

There are two tagged template literals for creating HTML and SVG elements: `HTML` and `SVG`.

```js
HTML`<h1>Hello, EchoX!</h1>`;
```

If multiple top-level nodes are given, the nodes are implicitly wrapped in a [document fragment](https://developer.mozilla.org/en-US/docs/Web/API/DocumentFragment).

```js
HTML`
  <h1>Hello A</h1>
  <h1>Hello B</h1>
  <h1>Hello C</h1>
`;
```

### Setting Attributes

You can set attributes (or styles, event listeners) by interpolating an object in place of attributes.

```js
HTML`<h1 ${{id: "title", className: "heading1"}}></h1>`;
```

Kebab-case attributes are typically specified in snake_case:

```js
HTML`<button ${{aria_label: "Close", aria_expanded: "false"}}></button>`;
```

But you can also specify them in kebab-case if you prefer:

```js
HTML`<button ${{"aria-label": "Close", "aria-expanded": "false"}}></button>`;
```

Styles are typically specified with prefix "style\_" or "style\-":

```js
HTML`<div ${{
  style_background: "steelblue",
  style_width: "100px",
  style_height: "100px",
}}></div>`;
```

Equivalent to:

```js
HTML`<div ${{
  "style-background": "steelblue",
  "style-width": "100px",
  "style-height": "100px",
}}></div>`;
```

If an attribute starts with "on", it is treated as an event listener.

```js
HTML`<button ${{onclick: () => alert("Hello, EchoX!")}}>Click me!</button>`;
```

The event object and the node are passed as the first and second arguments to the listener.

```js
HTML`<span ${{
  onmouseover: (event, node) => (node.style.background = "yellow"),
  onmousedown: (event, node) => (node.style.background = "red"),
  onmouseup: (event, node) => (node.style.background = "yellow"),
  onmouseout: (event, node) => (node.style.background = ""),
}}>
  hover me!
</span>`;
```

### Appending Nodes

If an interpolated data value is a node, it is inserted into the result at the corresponding location.

```js
const svg = SVG`<svg></svg>`;

HTML`<div>${svg}</div>`;
```

You can interpolate multiple nodes at once by using an array:

```js
HTML`<ul>${[
  HTML`<li>Item 1</li>`, // <li>Item 1</li>
  HTML`<li>Item 2</li>`, // <li>Item 2</li>
  HTML`<li>Item 3</li>`, // <li>Item 3</li>
]}</ul>`;
```

Falsy nodes and nested arrays will be filtered out.

```js
HTML`<ul>${[
  [null, 0, false], // Falsy node
  [HTML`<li>Item 1</li>`, HTML`<li>Item 2</li>`],
]}</ul>`;
```

### Binding Data

If a data attribute is specified, the data is mapped to a list of nodes and appended to the parent node. For other attributes, if the value is a constant, all the nodes are given the same attribute value; otherwise, if the value is a function, it is evaluated for each node, in order, being passed the current datum (_d_), the current index (_i_), the current data (_data_), and the current node (_node_) as positional parameters. The function's return value is then used to set each node's attribute.

```js
const items = ["red", "green", "blue"];

SVG`<svg>
  <circle ${{
    data: items,
    r: 10, // constant value
    fill: (d) => d, // function value
    cx: (d, i) => i * 100,
    cy: 50,
  }}/>
</svg>`;
```

This is equivalent to the following but with a more concise structure:

```js
const items = ["red", "green", "blue"];

const svg = SVG`<svg>${items.map(
  (d, i) =>
    SVG`<circle ${{
      r: 10,
      fill: d,
      cx: i * 100,
      cy: 50,
    }}/>`,
)}</svg>`;
```

The child node can also access its ancestor's data by function attributes.

```js
const items = ["red", "green", "blue"];

SVG`<svg>
  <g ${{
    data: items,
    transform: (d, i) => `translate(0, ${i * 100})`,
  }}>
    <circle ${{
      r: 10,
      fill: (d) => d, // Accessing item data.
    }}/>
  </g>
</svg>`;
```

Furthermore, the child node can also be a function, which is evaluated for each child node with the same positional parameters as the parent node.

```js
const items = ["red", "green", "blue"];

SVG`<svg>
  <g ${{
    data: items,
    transform: (d, i) => `translate(0, ${i * 100})`,
  }}>
    ${(d, i) => SVG`<circle ${{r: 10, fill: d}}/>`}
  </g>
</svg>`;
```

If the child data is also a function, it is evaluated for each child node with the same positional parameters as the parent node. The function's return value is then used to set the child node's data. This is useful for rendering nested data, such as a table of data.

```js
const table = [
  [11975, 5871, 8916, 2868],
  [1951, 10048, 2060, 6171],
  [8010, 16145, 8090, 8045],
  [1013, 990, 940, 6907],
];

HTML`<table>
  <tbody>
    <tr ${{data: table}}>
      <td ${{data: (d) => d}}>
       ${(d) => d}
      </td>
    </tr>
  </tbody>
</table>`;
```

If data is specified and an attribute starts with "on", it adds a _listener_ for that event. When the event fires, the _listener_ receives the current event (**e**), the current node (**node**), the current datum (**d**), the index (**i**), and the data array (**array**).

For all events, the listener receives _(event, node, d, i, array)_. For non-data-driven elements, `d`, `i`, and `array` will be `undefined`.

```js
const items = ["red", "green", "blue"];

SVG`<svg>
  <circle ${{
    data: items,
    r: 10,
    fill: (d) => d,
    onclick: (event, node, d, i) => {
      alert(`Item ${i} is ${d}`);
    },
  }}/>
</svg>`;
```

## Getting Started

There are several way to using EchoX.

### Installing from Package Manager

EchoX is typically installed via a package manager such as Yarn or NPM.

::: code-group

```sh [npm]
$ npm add -S echox
```

```sh [pnpm]
$ pnpm add -S echox
```

```sh [yarn]
$ yarn add -S echox
```

```sh [bun]
$ bun add -S echox
```

:::

EchoX can then imported as a namespace:

```js
import {html} from "echox";

const dom = html.div(["hello world"]);

document.body.append(dom);
```

### Imported as an ES module

In vanilla html, EchoX can be imported as an ES module, say from jsDelivr:

```html
<script type="module">
  import {html} from "https://cdn.jsdelivr.net/npm/echox/+esm";

  const dom = html.div(["hello world"]);

  document.body.append(dom);
</script>
```

### UMD Bundle

EchoX is also available as a UMD bundle for legacy browsers.

```html
<script src="https://cdn.jsdelivr.net/npm/echox"></script>
<script>
  const dom = ex.html.div(["hello world"]);

  document.body.append(dom);
</script>
```

## API Index

- [_ex_.**html**](#html) - create a html DOM with the specified attributes and child nodes.
- [_ex_.**reactive**](#reactive) - create a reactive scope, where store the declared states.
- [_reactive_.**state**](#reactive-state) - declare a state.
- [_reactive_.**computed**](#reactive-computed) - derive a computed state.
- [_reactive_.**effect**](#reactive-effect) - observe a effect.
- [_reactive_.**join**](#reactive-join) - get the states from the reactive scope.
- [_ex_.**HTML**](#html-template) - create HTML elements from a data-driven tagged template.
- [_ex_.**SVG**](#svg-template) - create SVG elements from a data-driven tagged template.
- [_ex_.**attr**](#attr) - get or set an attribute, style or event listener of a node.

## **html.[tagName](_[attributes,] children_)** {#html}

`html` is a proxy: each property is a tag factory (for example `html.div`, `html.span`). Calling `html(tagNamespace)` returns another proxy that creates elements in that namespace—useful for SVG:

```js
const svg = html("http://www.w3.org/2000/svg");
svg.circle({cx: 50, cy: 50, r: 40});
```

For a given tag, the signature is **`tagName(attributes?, children?)`**. If the first argument is a plain object, it is treated as **attributes** and the second argument is **children**; otherwise the first argument is **children** and attributes default to `{}`.

- **Children** are flattened (nested arrays are supported). Values that are not mountable are skipped (`null`, `undefined`, `false`); **`0` is kept** and rendered as text. Primitives become text nodes; existing DOM nodes are inserted as-is. A **function** child is reactive: it is re-run when tracked state changes, and its return value (nodes, text, arrays, or `null`) replaces that fragment.

- **Attributes** map to DOM properties or attributes. Values may be static or **functions** that read reactive state; those update when dependencies change. A **`style`** object sets inline styles; each style field may also be a function. Keys starting with **`on`** are registered as event listeners (`onclick`, …).

```js
html.p(["Hello", html.em(["EchoX"])]);
```

## **reactive()** {#reactive}

Returns a **builder** (`Reactive`) used to declare state and effects. Chain **`.state`**, **`.computed`**, and **`.effect`**, then call **`.join()`** to materialize a live **scope** object. Definition order between `state` and `computed` does not matter.

```js
const rx = reactive();
rx.state("n", 0).computed("double", (s) => s.n * 2);
```

## _reactive_.**state(_key, value_)** {#reactive-state}

Registers a **state** named `key` with initial `value`. After `join()`, the scope exposes `key` as a readable and assignable property; assignments schedule updates to any `computed`, `html` bindings, and `effect`s that depend on that state.

```js
reactive().state("count", 0).state("label", "go");
```

## _reactive_.**computed(_key, define_)** {#reactive-computed}

Registers a **derived** state under `key`. `define` is a function `(scope) => value` that reads other fields on `scope`. Computed values are recomputed when their dependencies change (lazily on read, with updates batched so a dependency change does not run the same computed more than once per flush).

```js
reactive()
  .state("x", 2)
  .computed("area", (s) => s.x * s.x);
```

## _reactive_.**effect(_effect_)** {#reactive-effect}

Registers a side effect. Effects run **after `join()`**, and again when any state read inside the effect changes. If `effect(scope)` **returns a function**, that function is treated as a **cleanup** and is called when the dispose function from `join()` runs (see below). Non-function return values are ignored.

```js
reactive()
  .state("n", 0)
  .effect((s) => {
    console.log("n =", s.n);
    return () => console.log("cleanup");
  });
```

## _reactive_.**join()** {#reactive-join}

Builds the reactive **scope** from the declared `state` and `computed` entries, runs all **effects** once, and returns a tuple **`[scope, dispose]`**.

- **`scope`**: proxy whose properties correspond to state and computed keys.

- **`dispose`**: call with no arguments to run every cleanup function returned from an **effect** (useful for tearing down subscriptions or manual DOM work).

```js
const [scope, dispose] = reactive().state("n", 0).effect((s) => s.n).join();

scope.n = 1;
dispose();
```

## **HTML**\`\<markup\>\` {#html-template}

Renders the specified markup as an HTML element and returns it. For more details, please refer to [Creating Elements](#creating-elements).

```js
const h1 = HTML`<h1>Hello, EchoX!</h1>`;
```

## **SVG**\`\<markup\>\` {#svg-template}

Renders the specified markup as an SVG element and returns it. For more details, please refer to [Creating Elements](#creating-elements).

```js
const svg = SVG`<svg ${{width: 100, height: 100}}></svg>`;
```

## **attr(_node_, _key_[, _value_])** {#attr}

If _value_ is not specified, gets the current value of the specified key of the specified node attributes.

```js
const div = HTML`<div ${{id: "title", style_background: "red"}}></div>`;

attr(div, "id"); // "title"
attr(div, "style-background"); // "red"
```

If _value_ is specified, sets the specified _attribute_ with the specified _value_ to the specified _node_.

```js
const svg = SVG`<svg></svg>`;

// Set attributes
attr(svg, "width", 100);
attr(svg, "height", 100);

// Set styles
attr(svg, "style-background", "steelblue");
attr(svg, "style-cursor", "pointer");

// Set event listeners
attr(svg, "onclick", (event, node) => {
  const current = attr(node, "style-background");
  const next = current === "steelblue" ? "orange" : "steelblue";
  attr(node, "style-background", next);
});
```

If _value_ is specified as null, remove that attribute.

```js
attr(input, "checked", null);
attr(div, "class", null);
attr(div, "style-color", null);
attr(span, "textContent", null);
```

If an event listener is specified as _null_, removes that event listener. Otherwise, removes the older one if exists and adds the new one.

```js
const svg = SVG`<svg></svg>`;
attr(svg, "onclick", () => alert("hello echox"));
attr(svg, "onclick", null); // Remove the event listener
```
