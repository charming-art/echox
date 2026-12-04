import {svg} from "../../src/index.js";

export function domSetFalsyChildren() {
  return svg`<svg><g/><text>hello</text></svg>`;
}
