import {svg} from "../../src/index.js";

export function domSetDataDrivenChildren() {
  return svg`<svg ${{
    width: 100,
    height: 100,
  }}>
    <g ${{
      data: [1, 2, 3],
    }}>
      <circle ${{cx: (d) => d * 20, cy: 50, r: 10}}/>
    </g>
  </svg>`;
}
