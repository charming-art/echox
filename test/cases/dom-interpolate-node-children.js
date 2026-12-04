import {svg} from "../../src/index.js";

export function domInterpolateNodeChildren() {
  return svg`<svg>
    <g ${{data: [1, 2, 3]}}>
      ${svg`<circle ${{r: 10}}/>`}
    </g>
  </svg>`;
}
