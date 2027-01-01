// Someone else's HTML as elements that are safe to show on a page that holds a
// key. Nothing is taken over: each allowed element is made anew, with only the
// allowed attributes, so whatever is not named here cannot reach the page.
const HTML = new Set(`a abbr audio b blockquote br caption cite code col colgroup data dd del details dfn div dl dt em figcaption figure
  h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p picture pre q rp rt ruby s samp small source span strong sub summary sup table tbody td
  tfoot th thead time tr u ul var video wbr`.split(/\s+/));
const MATH = new Set(`math semantics mrow mi mo mn ms mtext mspace msup msub msubsup mfrac msqrt mroot munder mover munderover
  mtable mtr mtd mstyle mpadded mphantom`.split(/\s+/));
/** Left out with everything in them; of any other unknown element the content stays. */
const REMOVED = new Set(`script style template noscript object embed svg title textarea select button input xmp noembed noframes
  plaintext annotation annotation-xml head`.split(/\s+/));
const PLAIN = new Set(["title", "alt", "lang", "dir", "datetime", "display", "scope"]);
const NUMBER = new Set(["width", "height", "start", "colspan", "rowspan"]);
const CLASSES = new Set(["blyg-transclusion", "blyg-partial", "blyg-tk-gen"]);
const MATH_NAMESPACE = "http://www.w3.org/1998/Math/MathML";

/** A web address in full, or null for anything else, such as `javascript:`. */
export function webAddress(value, base) {
  try {
    const url = new URL(value, base ?? undefined);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function attribute(tag, name, value, base) {
  if (PLAIN.has(name)) return value;
  if (NUMBER.has(name)) return /^-?\d{1,6}$/.test(value) ? value : null;
  if (name === "href" && tag === "a") return /^mailto:/i.test(value) ? value : webAddress(value, base);
  if (name === "src" && ["img", "video", "audio", "source"].includes(tag)) return webAddress(value, base);
  if (name === "poster" && tag === "video") return webAddress(value, base);
  if (name === "class") return value.split(/\s+/).filter((c) => CLASSES.has(c)).join(" ") || null;
  if (name === "data-blyg-origin") return value;
  return null;
}

/** Pictures of one pixel are there to count readers. */
const isCounter = (element) => ["width", "height"].some((side) => /^[01](?:px)?$/.test(element.getAttribute(side) ?? ""));

export function link(address, words) {
  const element = document.createElement("a");
  element.href = address;
  element.target = "_blank";
  element.rel = "noopener noreferrer";
  element.append(words);
  return element;
}

function copy(node, base) {
  if (node.nodeType === Node.TEXT_NODE) return [document.createTextNode(node.data)];
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const tag = node.localName;
  if (REMOVED.has(tag)) return [];
  if (tag === "iframe") {
    const address = webAddress(node.getAttribute("src"), base);
    if (!address) return [];
    const line = document.createElement("p");
    line.append(link(address, `Open what is embedded here, from ${new URL(address).host}`));
    return [line];
  }
  if (tag === "img" && isCounter(node)) return [];
  const children = [...node.childNodes].flatMap((child) => copy(child, base));
  const isMath = MATH.has(tag);
  if (!isMath && !HTML.has(tag)) return children;

  const element = isMath ? document.createElementNS(MATH_NAMESPACE, tag) : document.createElement(tag);
  for (const { name, value } of node.attributes) {
    const safe = attribute(tag, name, value, base);
    if (safe !== null) element.setAttribute(name, safe);
  }
  if (tag === "a" && element.hasAttribute("href")) {
    element.target = "_blank";
    element.rel = "noopener noreferrer";
  }
  if (tag === "img") element.loading = "lazy";
  if (tag === "video" || tag === "audio") {
    element.controls = true;
    element.preload = "none";
  }
  element.append(...children);
  return [element];
}

/** `base` is the address that relative links start from. */
export function cleaned(html, base) {
  const fragment = document.createDocumentFragment();
  // A parsed document that is not shown runs nothing and loads nothing.
  const { body } = new DOMParser().parseFromString(html, "text/html");
  fragment.append(...[...body.childNodes].flatMap((node) => copy(node, base)));
  return fragment;
}
