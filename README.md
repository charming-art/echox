# EchoX: UI = f(reactive, template)

<img src="./docs/public/logo.png" width="100"/>

Lit's templates, Solid's reactivity, D3's data joins — and no build step.

```js
import {reactive, html} from "echox";

function Counter({initial = 0} = {}) {
  return reactive()
    .state("count", initial)
    .computed("double", (d) => d.count * 2)
    .view(
      (d) =>
        html`<div>
          <button ${{onclick: () => d.count++}}>👍</button>
          <button ${{onclick: () => d.count--}}>👎</button>
          <span>${() => d.count} doubled is ${() => d.double}</span>
        </div>`,
    );
}

document.body.append(Counter({initial: 3}));
```

It works out of the box with no compilation or transpilation, while still giving you:

- **Fine-grained reactivity.** Only the bindings that read a changed state are updated — no virtual DOM, no diffing.
- **Readable templates.** Plain HTML and SVG in tagged template literals, with D3-style data joins.
- **Native DOM.** Templates return real nodes you can append anywhere.

## How it compares 🧮

|                 | EchoX            | React / Vue             | Lit                       | Solid                | D3             |
| --------------- | ---------------- | ----------------------- | ------------------------- | -------------------- | -------------- |
| Build step      | none             | JSX / SFC               | none                      | compiler             | none           |
| Component shape | declared options | hooks / Composition API | class fields              | signals in a closure | selections     |
| Updates         | fine-grained     | virtual DOM             | fine-grained per template | fine-grained         | manual         |
| Returns         | real DOM nodes   | owns a mount root       | custom elements           | real DOM nodes       | real DOM nodes |
| Data joins      | built in         | by hand                 | by hand                   | by hand              | built in       |
| Reactive state  | built in         | built in                | built in                  | built in             | none           |

Those are the defaults each library is built around, not the limits of what it can do: Vue
ships a runtime compiler that runs from a `<script>` tag, lit-html renders templates
without a custom element, and anyone can write a data join by hand. The row that rarely
bends is the first one — EchoX is published as an ES module and a UMD bundle, so a
`<script>` tag and the `ex` global are a complete install.

The **component shape** row is the one borrowed on purpose. Vue 2's Options API gave a
component a shape you could read at a glance: `data`, `computed`, `watch` and `render`,
each a named place to look. Vue 3's Composition API traded that for the flexibility of
React hooks — composable, but the structure went with it: a component became a flat body
of calls, organized however its author happened to organize it.

`reactive()` keeps the names and drops the fixed buckets. `state`, `computed`, `effect`
and `view` stand where Vue 2's options stood, so a component's whole surface is still
readable in one pass — but each is an ordinary method call rather than a key in one big
object, so you can group by **concern** instead of by kind:

```js
// Each concern declares its own state, computed values and effects, and composes.
function pagination(r, {size}) {
  return r
    .state("page", 0)
    .state("size", size)
    .computed("offset", (d) => d.page * d.size)
    .effect((d) => history.replaceState(null, "", `?page=${d.page}`));
}

function selection(r) {
  return r.state("selected", null).computed("hasSelection", (d) => d.selected !== null);
}

const table = selection(pagination(reactive(), {size: 10}))
  .state("rows", [])
  .view((d) => html`…`);
```

Vue 2 could not express that — a feature's state, computed values and watchers had to live
in three separate options — and Vue 3 can, but only by giving up the named structure. Here
declaration order never matters, so a concern can read state another one declares; chains
can be built in a loop or extended conditionally; and the only boundary is that every
declaration comes before `scope` or `view`, since one added after the scope is
materialized throws rather than being quietly ignored.

Each declaration is also tracked on its own, so a write re-runs only the bindings that
read it rather than re-rendering the component.

## Data joins 📊

Binding an array to an element renders one node per datum, the way D3 does. Make the data
a function and the join re-renders whenever that state changes.

```js
import {reactive, svg} from "echox";

const chart = reactive()
  .state("values", [20, 45, 30, 60])
  .view(
    (d) => svg`<svg ${{width: 420, height: 110}}>
      <rect ${{
        data: () => d.values,
        x: (v, i) => i * 50 + 5,
        y: (v) => 100 - v,
        width: 40,
        height: (v) => v,
        fill: "steelblue",
      }} />
    </svg>`,
  );
```

Every callback receives `(d, i, data, node)` — the datum, its index, the whole array and
the node — so one that takes the datum can read reactive state too, and each datum then
updates on its own.

## Shared state 🔗

`scope()` ends the chain without rendering anything, returning the scope directly. It is
how several views share one store, and it is what `view()` calls internally, so calling
both is safe — the effects still run once.

```js
import {reactive, html} from "echox";

const store = reactive().state("theme", "light").scope();

const toggle = html`<button ${{onclick: () => (store.theme = store.theme === "light" ? "dark" : "light")}}>
  toggle
</button>`;

const label = html`<span>${() => store.theme}</span>`;
```

Teardown is explicit. `dispose()` on the builder stops every binding it owns and runs the
effect cleanups, and it reaches components created inside its views, so one call at the
point where you appended covers the tree below it. Removing a node from the document does
not dispose it: echox hands you real nodes and does not own the page, so it does not try to
guess their lifetime from the DOM.

## Documentation 📚

https://echox.dev/

## License 📄

MIT@Bairui SU
