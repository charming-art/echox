import {html} from "../../src/index.js";

export function domSetNonMarkChildren() {
  return html`<div>hello<span>world</span>{key: "foo"}</div>`;
}
