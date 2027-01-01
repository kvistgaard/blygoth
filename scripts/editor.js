// Writes src/vendor/codemirror.js: the editor of the page for writing, as one
// file. Only needed for a newer version or another part of it:
//   npm install --no-save --prefix <empty folder> @codemirror/view @codemirror/state @codemirror/commands @codemirror/language @codemirror/autocomplete @lezer/markdown esbuild
//   node scripts/editor.js <that folder>
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const from = path.resolve(process.argv[2], "node_modules");
const to = fileURLToPath(new URL("../src/vendor/", import.meta.url));
const { build } = await import(pathToFileURL(path.join(from, "esbuild/lib/main.js")).href);

const { metafile } = await build({
  stdin: {
    contents: `export { Decoration, EditorView, ViewPlugin, WidgetType, keymap, placeholder } from "@codemirror/view";
export { Compartment, EditorSelection, EditorState } from "@codemirror/state";
export { defaultKeymap, history, historyKeymap, redo, undo } from "@codemirror/commands";
export { Language, defineLanguageFacet, syntaxTree } from "@codemirror/language";
export { autocompletion, completionKeymap, startCompletion } from "@codemirror/autocomplete";
export { GFM, parser } from "@lezer/markdown";`,
    resolveDir: from,
  },
  bundle: true, format: "esm", minify: true, legalComments: "none", metafile: true, absWorkingDir: from, outfile: path.join(to, "codemirror.js"),
});

// The licence of each package that is in it.
const names = [...new Set(Object.keys(metafile.inputs).map((file) => /^((?:@[^/]+\/)?[^/<]+)\//.exec(file)?.[1]).filter(Boolean))].sort();
const parts = await Promise.all(names.map(async (name) => {
  const { version } = JSON.parse(await readFile(path.join(from, name, "package.json"), "utf8"));
  return `=== ${name} ${version} ===\n\n${(await readFile(path.join(from, name, "LICENSE"), "utf8")).trim()}\n`;
}));
await writeFile(path.join(to, "codemirror.LICENSES.txt"), `codemirror.js is made by scripts/editor.js from these packages, unchanged.\n\n${parts.join("\n")}`);
