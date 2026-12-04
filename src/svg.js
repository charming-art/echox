import template, {RAW_TEXT_SVG} from "./template.js";

// Wrapping in <svg> puts the markup in foreign content, so descendants land in the SVG
// namespace; unwrapping afterwards preserves it.
export default template((markup) => {
  const element = document.createElement("template");
  element.innerHTML = `<svg>${markup}</svg>`;
  const content = document.createDocumentFragment();
  content.append(...element.content.firstChild.childNodes);
  return content;
}, RAW_TEXT_SVG);
