import assert from "node:assert/strict";
import test from "node:test";
import { highlightCode } from "../src/publish/code.js";
import { textContent } from "../src/publish/html.js";
import { render } from "../src/publish/markdown.js";

const htmlOf = (markdown) => render(markdown, { origin: "https://example.org/", kind: "note" }).html;

test("code gets colours when its language is known, and keeps every character", async () => {
  const plain = htmlOf('```sparql\nSELECT ?c\nWHERE { ?c a <http://x.org/C> FILTER(?n < 3 && "a\\\\b&amp;" != ?c) }\n```\n\n```turtle\n@prefix ex: <http://x.org/> .\nex:tom rdfs:label "Tom" . # a cat\n```\n\n```ttl\nex:tom a ex:Cat .\n```');
  const html = await highlightCode(plain);
  assert.match(html, /<code class="language-sparql"><span class="pl-k">SELECT<\/span> /);
  assert.match(html, /<span class="pl-k">@prefix<\/span> ex: <span class="pl-en">&lt;http:\/\/x\.org\/&gt;<\/span>/);
  assert.match(html, /<code class="language-ttl">ex:tom <span class="pl-k">a<\/span>/);
  assert.equal(html.replace(/<\/?span[^>]*>/g, ""), plain);
  assert.equal(textContent(html), textContent(plain));
});

test("an empty line after a comment does not take the colours from the next line", async () => {
  const html = await highlightCode(htmlOf("```sparql\n# Cats\n\nPREFIX ex: <http://x.org/>\n```"));
  assert.match(html, /<span class="pl-k">PREFIX<\/span> ex:/);
});

test("other code stays as it is", async () => {
  for (const markdown of ["```\na < b\n```", "```no-such-language\na < b\n```", "    indented", "Some `code` here"]) {
    const plain = htmlOf(markdown);
    assert.equal(await highlightCode(plain), plain);
  }
});

test("every language that is included can be used", async () => {
  const { createStarryNight, grammars } = await import("../src/vendor/starry-night/starry-night.js");
  const library = await createStarryNight(grammars);
  assert.deepEqual(library.missingScopes(), []);
  for (const scope of library.scopes()) library.highlight("a = 1 # x\n", scope);
});
