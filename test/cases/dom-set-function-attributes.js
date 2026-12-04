import {svg} from "../../src/index.js";

export function domSetFunctionAttributes() {
  return svg`<svg ${{
    width: () => 100,
    height: () => 200,
  }}/>`;
}
