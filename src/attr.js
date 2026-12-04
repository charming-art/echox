const setterCache = {};

const getterCache = {};

const protoOf = Object.getPrototypeOf;

// Listeners are kept per node so a later set can remove the previous one, and so a get
// can return the function that was registered rather than the internal wrapper.
const listeners = new WeakMap();

const isFunction = (value) => typeof value === "function";

export const isEvent = (key) => key.startsWith("on") || key.startsWith("On");

// Kebab-case attributes are typically written in snake_case.
const kebab = (key) => key.replace(/_/g, "-");

// The "on" prefix is stripped before kebab conversion, or on_click would become the
// event type "-click". Types are lowercased, so onClick listens for "click".
const typeOf = (key) => key.slice(2).replace(/^[-_]/, "").toLowerCase();

function descriptorOf(proto, key) {
  if (proto === null) return undefined;
  return Object.getOwnPropertyDescriptor(proto, key) ?? descriptorOf(protoOf(proto), key);
}

// Namespace is part of the key, or an HTML <a> and an SVG <a> would share a cached
// setter and applying one to the other throws.
function cacheKey(node, key) {
  return `${node.namespaceURI}|${node.nodeName}|${key}`;
}

function setterOf(node, key) {
  const id = cacheKey(node, key);
  return (setterCache[id] ??= descriptorOf(protoOf(node), key)?.set ?? 0);
}

function getterOf(node, key) {
  const id = cacheKey(node, key);
  return (getterCache[id] ??= descriptorOf(protoOf(node), key)?.get ?? 0);
}

// null, undefined and false all remove, as they all skip a child: a callback that
// returned nothing should not write the word "undefined" into the markup, and
// {class: on && "active"} should leave no class. A boolean property is unaffected either
// way, since node.checked = null is false too.
const isUnset = (value) => value === null || value === undefined || value === false;

export function set(node, key, value) {
  if (isEvent(key)) return setListener(node, typeOf(key), value);

  const name = kebab(key);
  if (name.startsWith("style-")) {
    const property = name.slice(6);
    if (isUnset(value)) node.style.removeProperty(property);
    else node.style.setProperty(property, value);
    return;
  }

  const setter = setterOf(node, name);
  if (isUnset(value)) {
    // Removing the attribute is what unsets one. It is not always enough, though:
    // textContent has no attribute at all, and a checked input keeps its state once the
    // attribute goes, because the attribute reflects the default rather than the current
    // value. So clear the property afterwards if it still holds something — but only a
    // string or a boolean. A number reads its default once the attribute is gone (tabIndex
    // becomes -1), and assigning to it would write a value straight back as tabindex="0".
    node.removeAttribute(name);
    if (!setter) return;
    const current = node[name];
    if (typeof current === "boolean") node[name] = false;
    else if (typeof current === "string" && current !== "") node[name] = "";
  } else if (setter) {
    setter.call(node, value);
  } else {
    node.setAttribute(name, value);
  }
}

function setListener(node, type, value) {
  const events = listeners.get(node) ?? {};
  const previous = events[type];
  // With the same options it was added under: removeEventListener matches on capture, so a
  // capturing listener removed without them stayed registered and kept firing.
  if (previous !== undefined) node.removeEventListener(type, previous.wrapper, previous.options);
  delete events[type];

  // undefined removes the listener, like null, rather than registering a non-function
  // that would throw when the event fires.
  const [listener, options] = Array.isArray(value) ? value : [value];
  if (isFunction(listener)) {
    const wrapper = (event) => listener(event, node, undefined, undefined, undefined);
    events[type] = {listener, wrapper, options};
    node.addEventListener(type, wrapper, options);
  }

  listeners.set(node, events);
}

export function get(node, key) {
  // The listener as it was registered here, not the wrapper that carries the node and
  // datum into it. A template wraps the callback once more before registering, so for a
  // listener it set this is that wrapper rather than the callback the template was given.
  if (isEvent(key)) return listeners.get(node)?.[typeOf(key)]?.listener;

  const name = kebab(key);
  if (name.startsWith("style-")) return node.style.getPropertyValue(name.slice(6));

  // The property is preferred over the attribute, which goes stale as soon as a user
  // types into an input. SVG reflects many attributes as animated objects rather than
  // primitives, so those fall back to the attribute.
  const getter = getterOf(node, name);
  if (getter) {
    const value = getter.call(node);
    if (value === null || typeof value !== "object") return value;
  }
  return node.getAttribute(name);
}
