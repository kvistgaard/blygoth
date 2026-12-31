// Writes src/vendor/starry-night: the highlighter that blygoth includes, with
// the languages below. Only needed for a newer version or another language:
//   npm install --no-save --prefix <empty folder> @wooorm/starry-night@3.12.0 esbuild@0.28.2
//   node scripts/highlighter.js <that folder>
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// More than starry-night's own list of common languages, which are all in.
const ALSO = `sparql turtle jsonc toml console cypher batchfile clojure lisp dockerfile haskell powershell prolog
  scala julia matlab dax mermaid xquery bibtex tex xslt jinja liquid http`.split(/\s+/);

const from = path.resolve(process.argv[2], "node_modules");
const to = fileURLToPath(new URL("../src/vendor/starry-night/", import.meta.url));
const library = path.join(from, "@wooorm/starry-night");
const { all, common } = await import(pathToFileURL(path.join(library, "index.js")).href);
const { build } = await import(pathToFileURL(path.join(from, "esbuild/lib/main.js")).href);

const chosen = new Map();
function add(grammar) {
  if (chosen.has(grammar.scopeName)) return;
  chosen.set(grammar.scopeName, grammar);
  for (const scope of grammar.dependencies ?? []) add(all.find(({ scopeName }) => scopeName === scope));
}
common.forEach(add);
for (const name of ALSO) add(all.find(({ names }) => names.includes(name)));

// Turtle and SPARQL: here an empty line would open a statement that takes in the
// line below it, which GitHub avoids. With this, both give the same colours.
const TURTLE = [String.raw`(?i)^(?!@|\\#|PREFIX|BASE)`, String.raw`(?i)^(?!@|\\#|PREFIX|BASE|$)`];

const files = [...chosen.keys()].sort().map((scope) => `lang/${scope}.js`);
await mkdir(to, { recursive: true });
await build({
  stdin: {
    contents: `export { createStarryNight } from "./lib/index.js";\n${files.map((file, i) => `import g${i} from "./${file}";`).join("\n")}
export const grammars = [${files.map((_, i) => `g${i}`).join(", ")}];`,
    resolveDir: library,
  },
  plugins: [{
    name: "blygoth",
    setup: ({ onResolve, onLoad }) => {
      onLoad({ filter: /source\.turtle\.js$/ }, async ({ path: file }) => {
        const text = await readFile(file, "utf8");
        if (!text.includes(TURTLE[0])) throw new Error("The rule for Turtle is another one now: compare the colours with GitHub's");
        return { contents: text.replace(TURTLE[0], () => TURTLE[1]) };
      });
      onResolve({ filter: /^#get-oniguruma$/ }, () => ({ path: "wasm", namespace: "blygoth" }));
      onLoad({ filter: /.*/, namespace: "blygoth" }, () => ({
        contents: `import { readFile } from "node:fs/promises";\nexport const getOniguruma = () => readFile(new URL("onig.wasm", import.meta.url));`,
      }));
    },
  }],
  bundle: true, format: "esm", platform: "node", minify: true, legalComments: "none", outfile: path.join(to, "starry-night.js"),
});
await copyFile(path.join(from, "vscode-oniguruma/release/onig.wasm"), path.join(to, "onig.wasm"));

// The licences: of the three packages, and of each language that is included.
const read = (file) => readFile(path.join(from, file), "utf8");
const versionOf = async (name) => `${name} ${JSON.parse(await read(`${name}/package.json`)).version}`;
const sections = (await read("@wooorm/starry-night/notice")).split(/\n(?==+\nFiles in `starry-night`)/)
  .filter((section) => files.some((file) => section.match(/^Files in `starry-night`: (.*)$/m)?.[1].split(/,\s*/).includes(file)));
const named = new Set(sections.flatMap((section) => section.match(/^Files in `starry-night`: (.*)$/m)[1].split(/,\s*/)));
const without = files.filter((file) => !named.has(file));
if (without.length) throw new Error(`No licence found for ${without.join(", ")}`);
await writeFile(path.join(to, "LICENSES.txt"), `starry-night.js is made by scripts/highlighter.js from the packages below, with one
rule for Turtle changed; onig.wasm is unchanged.

${(await Promise.all([
    ["@wooorm/starry-night", "license"], ["vscode-textmate", "LICENSE.md"], ["vscode-oniguruma", "LICENSE.txt"], ["vscode-oniguruma", "NOTICES.txt"],
  ].map(async ([name, file]) => `=== ${await versionOf(name)} ===\n\n${(await read(`${name}/${file}`)).trim()}\n`))).join("\n")}
The languages:

${sections.join("\n").trim()}
`);
