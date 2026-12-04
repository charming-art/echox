# EchoX: UI = f(reactive, template)

<img src="./docs/public/logo.png" width="100"/>

A lightweight reactive UI framework for declarative DOM manipulation, alternative to React, Vue and jQuery for small projects.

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

A view is disposed on its own once its root has been mounted and later removed from the
document. For a scope you keep by hand, call `dispose()` on the builder: it runs the
effect cleanups once and stops every binding it owns.

## Documentation 📚

https://echox.dev/

## License 📄

MIT@Bairui SU
