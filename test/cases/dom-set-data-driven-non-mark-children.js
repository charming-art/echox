import {html} from "../../src/index.js";

export function domSetDataDrivenNonMarkChildren() {
  return html`<div>
    <span
      ${{
        data: [1, 2, 3],
        textContent: (d, i) => `${i}-${d}`,
      }}
    />
  </div>`;
}
