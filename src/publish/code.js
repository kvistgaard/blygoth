// Colours for code whose language is named after the three backticks. The
// library is starry-night, an open version of what GitHub uses, with the same
// languages. Only pages have the colours: the published posts and the feed keep
// plain code and the name of its language.
const CODE = /(<pre><code class="language-([^"]+)">)([^<]+)(?=<\/code><\/pre>)/g;

const CHARACTERS = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" };
const plain = (html) => html.replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => CHARACTERS[entity]);
const escaped = (text) => text.replace(/[&<>"]/g, (character) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[character]};`);

const htmlOf = ({ type, value, properties, children }) => {
  if (type === "text") return escaped(value);
  const inside = children.map(htmlOf).join("");
  return type === "root" ? inside : `<span class="${properties.className.join(" ")}">${inside}</span>`;
};

let loading;
// It is large, so it is read only for a page with such code.
const load = () => (loading ??= import("../vendor/starry-night/starry-night.js").then(({ createStarryNight, grammars }) => createStarryNight(grammars)));

/** `html` with colours in its code. Code in a language that is not known stays as it is. */
export async function highlightCode(html) {
  if (!html.includes('<pre><code class="language-')) return html;
  const library = await load();
  return html.replace(CODE, (whole, start, language, code) => {
    const scope = library.flagToScope(plain(language));
    return scope ? start + htmlOf(library.highlight(plain(code), scope)) : whole;
  });
}
