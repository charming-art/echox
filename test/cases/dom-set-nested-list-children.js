import {svg} from "../../src/index.js";

export function domSetNestedListChildren() {
  return svg`<svg ${{
    width: 100,
    height: 100,
  }}>
    ${[[1, 2, 3].map((d) => svg`<circle ${{r: d}}/>`)]}
  </svg>`;
}
