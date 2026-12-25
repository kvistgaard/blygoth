// A small XML reader for feeds. It refuses a DOCTYPE that declares anything, so
// a feed cannot define entities, and it returns null for text that is not
// well formed enough to trust.
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

function decode(text) {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) => {
    if (name) return NAMED[name] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
  });
}

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*>|<(\/?)([^\s/>]{1,200})(?=[\s/>])((?:"[^"]*"|'[^']*'|[^"'>])*)>|[^<]+/giy;
const ATTRIBUTE = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const MAX_DEPTH = 200;

const newNode = (name) => ({ name, attributes: {}, children: [], text: "", content: [] });

function addText(node, text) {
  node.text += text;
  node.content.push(text);
}

/** Parse to nested `{ name, attributes, children, text, content }`, or null. */
export function parseXml(source) {
  const root = newNode("");
  const stack = [root];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const match = TOKEN.exec(source);
    if (!match) return null;
    const [token, cdata, closing, name, rest] = match;
    const parent = stack.at(-1);
    if (cdata !== undefined) addText(parent, cdata);
    else if (name === undefined) {
      if (token[0] !== "<") addText(parent, decode(token));
    } else if (closing) {
      if (stack.length === 1 || parent.name !== name) return null;
      stack.pop();
    } else {
      const node = newNode(name);
      for (const [, key, double, single] of rest.matchAll(ATTRIBUTE)) {
        const value = double ?? single;
        if (value !== undefined) node.attributes[key] = decode(value);
      }
      parent.children.push(node);
      parent.content.push(node);
      if (!rest.endsWith("/")) {
        if (stack.length > MAX_DEPTH) return null;
        stack.push(node);
      }
    }
  }
  return stack.length === 1 && root.children.length === 1 ? root.children[0] : null;
}

const escapeXml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** The source of a node's children, for Atom's inline XHTML. */
export function innerXml(node) {
  return node.content.map((part) => {
    if (typeof part === "string") return escapeXml(part);
    const attributes = Object.entries(part.attributes).map(([key, value]) => ` ${key}="${escapeXml(value)}"`).join("");
    return `<${part.name}${attributes}>${innerXml(part)}</${part.name}>`;
  }).join("");
}
