import {isEvent, set} from "./attr.js";
import {detach, nest, run, track} from "./track.js";

const TYPE_ELEMENT = 1;

const TYPE_COMMENT = 8;

const TYPE_FRAGMENT = 11;

// Markers are terminated on both sides, so an interpolation sitting next to a digit or
// another marker cannot merge with it.
const MARKER = /^::(\d+)::$/;

// Something shaped like a marker with more after its terminator, which is a mistake worth
// reporting. Text that merely opens with "::" is not: a comment of your own numbered
// "::1 of 3" used to be rejected as a malformed interpolation.
const MALFORMED = /^::\d+::/;

// Elements whose content the parser treats as raw text, where a marker cannot be placed,
// paired with whether the parser honours a self-closing tag. Outside foreign content only
// void elements close themselves: the slash on <textarea /> is ignored and the element
// swallows the rest of the markup, so raw text has to be entered all the same.
const HTML = {rawText: new Set(["script", "style", "textarea", "title"]), selfClosing: false};

// Inside <svg> the markup is foreign content, where any tag may close itself and <title>
// and <textarea> are ordinary elements: a marker in an SVG <title> is a child like any
// other, not raw text.
export const SVG = {rawText: new Set(["script", "style"]), selfClosing: true};

// Elements whose subtree is foreign content, wherever they appear: an <svg> in an HTML
// template is read by SVG's rules, not HTML's, or <svg><title/></svg> trapped the scanner
// in raw text and every interpolation after it was reported as being inside a <title>.
const FOREIGN = new Set(["svg", "math"]);

// Inside foreign content these are HTML integration points: their children are parsed as
// HTML again, so <foreignObject><textarea> is raw text while <svg><textarea> is not. Which
// names count depends on the namespace — <mi> is one in MathML and an unknown element in
// SVG — and merging the two made the scanner stricter than the parser it models.
const INTEGRATION = {
  svg: new Set(["foreignobject", "desc", "title"]),
  math: new Set(["mi", "mo", "mn", "ms", "mtext", "annotation-xml"]),
};

const SPACE = /\s/;

// What may follow a tag's name: whitespace, a slash, ">", or the end of this string.
const isTagEnd = (character) =>
  character === undefined || character === "/" || character === ">" || SPACE.test(character);

const ATTRIBUTE_VALUE = "echox: cannot interpolate an attribute value; interpolate the whole attribute object";

const TAG_OBJECT = "an interpolation in a tag must be an object of attributes";

const isFunction = (value) => typeof value === "function";

const isNode = (value) => value?.nodeType !== undefined;

const isFalsy = (value) => value === null || value === undefined || value === false;

const isOptions = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

export default function template(parse, dialect = HTML) {
  // Parsing is the expensive step, and a tagged template passes the identical strings
  // array on every evaluation of the same literal site, so parse once and clone per
  // render. One cache per tag: the strings alone do not say which parse produced the
  // content, so sharing it across html and svg hands back the wrong namespace.
  const cache = new WeakMap();

  return function (strings, ...values) {
    let content = cache.get(strings);
    if (content === undefined) cache.set(strings, (content = parse(markup(strings, dialect))));
    const root = content.cloneNode(true);
    hydrate(root, values, null);
    return postprocess(root);
  };
}

// Builds the marker string, placing each interpolation as an attribute name when it sits
// inside a tag and as a comment node otherwise. Comments let the parser split surrounding
// text, so markers mixed into text — and several in one text node — both work.
function markup(strings, dialect) {
  const state = {
    inTag: false,
    closing: false,
    quote: null,
    raw: null,
    comment: false,
    tag: "",
    equals: false,
    value: false,
    // The foreign-content boundaries currently open, innermost last.
    context: [],
  };
  let markup = "";
  for (let i = 0; i < strings.length; i++) {
    scan(strings[i], state, dialect);
    markup += strings[i];
    if (i === strings.length - 1) break;
    if (state.raw) throw new Error(`echox: cannot interpolate inside <${state.raw}>`);
    if (state.comment) throw new Error("echox: cannot interpolate inside a comment");
    // A closing tag carries no attributes, so the parser drops the marker and the
    // attribute object went with it, the only misplaced interpolation that said nothing.
    if (state.closing && state.inTag) throw new Error(`echox: cannot interpolate in a closing tag </${state.tag}>`);
    // A marker here would be read as an attribute name, so the tag would come out named
    // after the interpolation rather than its value. Nothing is dynamic about a tag name.
    if (/<\/?$/.test(markup)) throw new Error("echox: cannot interpolate a tag name");
    // Quoted or not, an interpolation standing in for part of an attribute's value is the
    // same mistake and gets the same message. Reading it off the scanner catches
    // class=a${x}, which a test for a trailing "=" missed, and class= ${x}, where the
    // space used to end a value that had not started.
    if (state.quote || state.equals || state.value) throw new Error(ATTRIBUTE_VALUE);
    if (!state.inTag) markup += `<!--::${i + 1}::-->`;
    else markup += ` ::${i + 1}:: `;
  }
  return markup;
}

// The rules in force where the scanner stands: the dialect of the tag function, unless an
// <svg> or <math> is open, and then SVG's — or HTML's again inside an integration point.
// Foreign content is foreign content either way: MathML has no raw text of its own and
// honours a self-closing tag just as SVG does.
function rulesOf(state, dialect) {
  const open = state.context[state.context.length - 1];
  if (open === undefined) return dialect;
  return open.html ? HTML : SVG;
}

// The namespace whose integration points apply where the scanner stands, or null in HTML.
function namespaceOf(state, dialect) {
  const open = state.context[state.context.length - 1];
  if (open !== undefined) return open.html ? null : open.tag;
  // An svg template is foreign content from its first tag, with no <svg> of its own to
  // open it: the wrapper the parser needs is added after the markup is scanned.
  return dialect === SVG ? "svg" : null;
}

// Tracks tag, quote and raw-text state so a ">" inside an attribute value does not read
// as the end of a tag.
function scan(string, state, dialect) {
  let i = 0;
  while (i < string.length) {
    if (state.raw) {
      // The name has to end where the parser says a tag's name ends, or </stylex> read as
      // the close of a <style>: raw text was left early, and a marker after it reached the
      // DOM as its own source text.
      const lower = string.toLowerCase();
      const end = `</${state.raw}`;
      let close = lower.indexOf(end, i);
      while (close >= 0 && !isTagEnd(lower[close + end.length])) close = lower.indexOf(end, close + 1);
      if (close < 0) return;
      state.raw = null;
      // Resumed at the "<", so the end tag is read like any other: skipping past it left
      // the scanner outside a tag with stale state, and an interpolation among that end
      // tag's attributes was neither applied nor reported.
      i = close;
      continue;
    }
    if (state.comment) {
      const close = string.indexOf("-->", i);
      if (close < 0) return;
      state.comment = false;
      i = close + 3;
      continue;
    }
    const character = string[i];
    if (state.quote) {
      if (character === state.quote) state.quote = null;
    } else if (state.inTag) {
      if (character === '"' || character === "'") {
        state.quote = character;
        state.equals = false;
        state.value = false;
      } else if (character === "=") {
        state.equals = true;
      } else if (character === ">") {
        state.inTag = false;
        state.equals = false;
        state.value = false;
        // A tag that closes itself has no content, so it opens no raw-text region: a
        // self-closing <title /> used to trap the scanner in raw text for the rest of the
        // template, swallowing every marker after it. Only where the parser honours the
        // slash, though — read as closed in HTML, a <textarea /> swallowed the rest of the
        // markup into its value instead, which is worse than the error it replaced.
        // The rules for the content this tag sits in, which inside an <svg> or a <math>
        // are SVG's whatever tag function is being used.
        const outer = rulesOf(state, dialect);
        let closed = state.closing;
        // A <svg/> closes itself even in an HTML template: the element is foreign content
        // itself, so the parser honours the slash on it.
        if (!closed && (outer.selfClosing || FOREIGN.has(state.tag))) {
          let j = i - 1;
          while (j >= 0 && SPACE.test(string[j])) j--;
          closed = string[j] === "/";
        }
        if (!closed && outer.rawText.has(state.tag)) state.raw = state.tag;
        if (state.closing) {
          // Popped by name, not blindly: an unclosed boundary inside this one would
          // otherwise leave the wrong rules in force for the rest of the template.
          for (let k = state.context.length - 1; k >= 0; k--) {
            if (state.context[k].tag !== state.tag) continue;
            state.context.length = k;
            break;
          }
        } else if (!closed) {
          const namespace = namespaceOf(state, dialect);
          if (FOREIGN.has(state.tag)) state.context.push({tag: state.tag, html: false});
          else if (namespace !== null && INTEGRATION[namespace].has(state.tag)) {
            state.context.push({tag: state.tag, html: true});
          }
        }
      } else if (SPACE.test(character)) {
        // Whitespace is allowed between "=" and the value, so it ends a value only once
        // one has started; otherwise class= ${x} read as a bare attribute name and the
        // marker reached the DOM.
        if (state.value) state.equals = state.value = false;
      } else if (state.equals) {
        state.value = true;
      }
    } else if (character === "<") {
      if (string.startsWith("<!--", i)) {
        state.comment = true;
        i += 4;
        continue;
      }
      // A "<" opens a tag only when a name follows it. Anything else is text, the way the
      // HTML parser reads it, and must not leave the scanner thinking it is in a tag —
      // which turned a later interpolation into an attribute marker in the middle of text.
      const open = /^<\/?[a-zA-Z][^\s/>]*/.exec(string.slice(i));
      if (open === null) {
        i++;
        continue;
      }
      state.inTag = true;
      state.closing = open[0][1] === "/";
      state.tag = open[0].replace(/^<\/?/, "").toLowerCase();
      i += open[0].length;
      continue;
    }
    i++;
  }
}

// Collects every dynamic site before touching the DOM, then applies them. A data join is
// not descended into, because its subtree is instantiated once per datum from the
// blueprint instead.
function hydrate(root, values, context) {
  const sites = [];
  collect(root, values, sites);
  for (const site of sites) {
    if (site.comment) applyChildren(site, values, context);
    else if (site.join) applyJoin(site, values, context);
    else applyAttributes(site.node, site.attrs, context);
  }
}

function collect(node, values, sites) {
  for (const child of node.childNodes) {
    const site = siteOf(child, values);
    if (site !== null) sites.push(site);
    if (site === null || !site.join) collect(child, values, sites);
  }
}

function siteOf(node, values) {
  if (node.nodeType === TYPE_COMMENT) {
    const index = indexOf(node.data, values.length);
    return index === null ? null : {node, comment: true, index};
  }
  if (node.nodeType !== TYPE_ELEMENT) return null;

  // Merge every marker object on this element before applying any of them, so a data
  // join never clones a node whose other attributes are still pending.
  let options = null;
  for (const name of node.getAttributeNames()) {
    const index = indexOf(name, values.length);
    if (index === null) continue;
    node.removeAttribute(name);
    const value = values[index];
    // Any falsy value adds nothing, so ${on && {...}} and ${items.length && {...}} both
    // pass. Unlike a child, where 0 and "" are text worth rendering, there is nothing here
    // for them to mean. Anything else that is not an attribute object is a mistake, and
    // used to vanish without a word.
    if (!value) continue;
    if (!isOptions(value)) throw new Error(`echox: ${TAG_OBJECT}`);
    options = Object.assign(options ?? {}, value);
  }
  if (options === null) return null;

  const {data, ...attrs} = options;
  return {node, comment: false, join: Object.hasOwn(options, "data"), data, attrs};
}

function indexOf(string, length) {
  const trimmed = string.trim();
  const marker = MARKER.exec(trimmed);
  const index = marker === null ? null : +marker[1];
  if (index !== null && index >= 1 && index <= length) return index - 1;
  // Only something shaped like a marker is a mistake worth reporting; a comment of your
  // own that happens to open with "::" is just a comment. An index with no interpolation
  // behind it counts: it stood for nothing, and used to delete the comment it came from.
  if (index !== null || MALFORMED.test(trimmed)) throw new Error(`echox: malformed interpolation "${trimmed}"`);
  return null;
}

function applyAttributes(node, attrs, context) {
  for (const [key, value] of Object.entries(attrs)) {
    // Listeners are not tracked; re-running one would only re-register it. The test for
    // one is shared with attr, which used to accept an "On" prefix this did not: OnClick
    // took the binding path instead, so it was called once at render and never again.
    if (isEvent(key)) set(node, key, listener(value, node, context));
    // Tracking every function is what makes a binding live. One that reads no state
    // collects no dependencies and so simply runs once, like a plain data callback.
    else if (isFunction(value)) track(() => set(node, key, call(value, context, node)));
    else set(node, key, value);
  }
}

// Every callback gets the same d3-style signature, with the datum fields left undefined
// outside a data join.
function call(value, context, node) {
  return value(context?.[0], context?.[1], context?.[2], node);
}

function listener(value, node, context) {
  const [callback, options] = Array.isArray(value) ? value : [value];
  if (!isFunction(callback)) return value;
  return [(event) => callback(event, node, context?.[0], context?.[1], context?.[2]), options];
}

function applyChildren(site, values, context) {
  const value = values[site.index];
  const anchor = site.node;
  if (!isFunction(value)) return anchor.replaceWith(...normalize(value, context, anchor, false));

  // The comment marker stays as an anchor so the binding can re-render in place, emptied
  // so it does not show the internal marker in the rendered markup.
  anchor.data = "";

  // Each pass builds under its own owner, so the branch it replaces has its bindings
  // disposed — without that a binding in a branch that is gone keeps running against a
  // detached node. A fresh owner rather than a reused one is what keeps a callback that
  // throws from freezing the mounted DOM: only the failed pass is discarded, and the
  // current nodes keep live bindings. The callback has to run inside the owner, since the
  // nodes it builds are what the owner is there to hold.
  let region = null;
  let nodes = [];

  const live = track(() => {
    const next = nest();
    let built;
    try {
      run(next, () => (built = normalize(call(value, context, anchor), context, anchor, true)));
    } catch (error) {
      detach(next);
      throw error;
    }
    if (region !== null) detach(region);
    region = next;
    for (const node of nodes) node.remove();
    anchor.before(...built);
    nodes = built;
  });

  // With no dependencies this can never re-render, so the anchor is not needed and the
  // result is exactly what a static interpolation produces.
  if (!live) anchor.remove();
}

// fresh says the value was produced by a call made for this position, so any node in it
// is this position's own. A constant is shared by every datum instead, and has to be
// cloned, or each datum would move the one node rather than get a copy.
function normalize(value, context, node, fresh) {
  const nodes = [];
  for (const child of [value].flat(Infinity)) {
    // A function is called wherever it appears, in or out of a data join. Left uncalled,
    // it used to reach the DOM as its own source text.
    const called = isFunction(child);
    const resolved = called ? call(child, context, node) : child;
    if (isFalsy(resolved)) continue;
    if (!isNode(resolved)) {
      nodes.push(document.createTextNode(String(resolved)));
      continue;
    }
    const owned = fresh || called || context === null ? resolved : resolved.cloneNode(true);
    // Inserting a fragment empties it, so hold its children instead. Holding the fragment
    // left the binding with nothing it could remove on the next pass.
    if (owned.nodeType === TYPE_FRAGMENT) nodes.push(...owned.childNodes);
    else nodes.push(owned);
  }
  return nodes;
}

function applyJoin(site, values, context) {
  const {node, attrs} = site;

  // The subtree is kept as a blueprint, so the join can be rebuilt when its data
  // changes, and an anchor marks where the clones belong.
  const blueprint = node.cloneNode(true);
  const anchor = document.createComment("");
  node.replaceWith(anchor);

  // Each pass builds under its own owner, so the clones it replaces have their bindings
  // disposed, and a datum whose binding throws costs only the pass that failed: the rows
  // on screen stay where they are rather than being swept away, as in applyChildren.
  let region = null;
  let clones = [];

  const live = track(() => {
    const data = dataOf(site, context, anchor);
    const next = nest();
    const built = [];
    const fragment = document.createDocumentFragment();
    try {
      run(next, () => {
        for (let i = 0; i < data.length; i++) {
          const clone = blueprint.cloneNode(true);
          const scoped = [data[i], i, data];
          applyAttributes(clone, attrs, scoped);
          hydrate(clone, values, scoped);
          built.push(clone);
          fragment.append(clone);
        }
      });
    } catch (error) {
      detach(next);
      throw error;
    }
    if (region !== null) detach(region);
    region = next;
    for (const clone of clones) clone.remove();
    anchor.before(fragment);
    clones = built;
  });

  if (!live) anchor.remove();
}

function dataOf(site, context, node) {
  const data = isFunction(site.data) ? call(site.data, context, node) : site.data;
  // A string has a numeric length too, and used to render one clone per character.
  if (typeof data !== "object" || data === null || typeof data.length !== "number") {
    throw new Error("echox: data must be an array");
  }
  return data;
}

// A lone node is detached from the fragment, so it does not carry a phantom parent.
function postprocess(root) {
  if (root.firstChild !== root.lastChild) return root;
  const node = root.firstChild;
  if (node !== null) root.removeChild(node);
  return node;
}
