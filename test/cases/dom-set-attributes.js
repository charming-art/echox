import {svg} from "../../src/index.js";

export function domSetAttributes() {
  return svg`<svg ${{
    width: 100,
    height: 200,
  }}/>`;
}
