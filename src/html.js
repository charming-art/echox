import template from "./template.js";

// A template element parses any fragment correctly — it does not foster-parent a bare
// <tr> or <option> away — and its content is inert, so no image loads or scripts run.
export default template((markup) => {
  const element = document.createElement("template");
  element.innerHTML = markup;
  return element.content;
});
