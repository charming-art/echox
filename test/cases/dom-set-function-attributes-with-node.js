import {svg} from "../../src/index.js";

export function domSetFunctionAttributesWithNode() {
  return svg`<svg ${{
    width: (d, i, data, node) => node.clientWidth,
    height: (d, i, data, node) => node.clientHeight,
  }}/>`;
}
