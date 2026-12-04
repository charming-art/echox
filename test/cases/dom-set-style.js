import {svg} from "../../src/index.js";

export function domSetStyle() {
  return svg`<svg ${{
    style_font_size: "100px",
    style_stroke_width: 2,
  }}/>`;
}
