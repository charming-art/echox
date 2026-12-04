import {svg} from "../../src/index.js";

export function domInterpolateChildren() {
  return svg`<svg>
    ${["hello", null, false, 1, {text: "world"}]}
  </svg>`;
}
