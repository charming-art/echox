import {svg} from "../../src/index.js";

export function domSetDataChildrenStringNodes() {
  return svg`<svg>
    <g ${{data: [1, 2, 3]}}>
      hello
    </g>
  </svg>`;
}
