// Finding <link> elements by reading the page as text, as §15.4 step 1 defines.
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

function decodeAmp(value) {
  return value.replace(/&(?:amp|#(\d+)|#x([0-9a-f]+));/gi, (whole, dec, hex) => {
    if (!dec && !hex) return "&";
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

/** Every `<link>` in document order as `{ rel: [...], type, href }`. */
export function linkElements(html) {
  const links = [];
  const opening = /<link(?=[\s/])/gi;
  while (opening.exec(html)) {
    const end = html.indexOf(">", opening.lastIndex);
    if (end === -1) break;
    const body = html.slice(opening.lastIndex, end);
    opening.lastIndex = end;
    const attributes = {};
    for (const [, name, double, single, bare] of body.matchAll(ATTRIBUTE)) {
      const key = name.toLowerCase();
      if (!(key in attributes)) attributes[key] = decodeAmp(double ?? single ?? bare ?? "");
    }
    links.push({
      rel: (attributes.rel ?? "").toLowerCase().split(/\s+/).filter(Boolean),
      type: (attributes.type ?? "").split(";")[0].trim().toLowerCase(),
      href: attributes.href ?? null,
    });
  }
  return links;
}

export function findLink(html, rel, types = null) {
  return linkElements(html).find((link) =>
    link.href && link.rel.includes(rel) && (!types || types.includes(link.type)))?.href ?? null;
}
