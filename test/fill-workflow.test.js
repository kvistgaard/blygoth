import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { askClaude, fillFile } from "../src/publish/fill.js";

const said = (passage) => [
  { type: "assistant", message: { model: "claude-opus-5-6", content: [{ type: "text", text: "…" }] } },
  { type: "result", result: `<passage>${passage}</passage>` },
].map((line) => JSON.stringify(line)).join("\n");

async function folderWith(posts) {
  const folder = await mkdtemp(path.join(tmpdir(), "fill-"));
  await mkdir(path.join(folder, "posts"));
  for (const [name, text] of Object.entries(posts)) await writeFile(path.join(folder, "posts", name), text);
  return folder;
}
const ID = "0t8ngcgtsszr8ttnxdfre5gr4t";
const POSTS = {
  "talk.md": `---\nid: ${ID}\nkind: thread\nstate: publish\n---\n# The talk\n\nWhat I said.\n`,
  "2027-01-01-1000.md": "---\nstate: publish\nthread: talk\n---\nA note in the talk, long enough to show a style.\n",
  "2027-01-01-1100.md": "---\nstate: draft\nthread: talk\n---\nNot ready.\n",
  "new.md": "---\nstate: publish\n---\nBefore.\n\n[TK]\nSum up [[talk]]\n[/TK]\n\n[TK]\nKept\n[=]\nAs it was.\n[/TK]\n\n[TK]\nAnd this\n[/TK]\n",
};

test("the open gaps of a post are filled, one after another, and the post becomes a draft", async () => {
  const folder = await folderWith(POSTS);
  const requests = [];
  const ask = async (request) => { requests.push(request); return said(`Text ${requests.length}.`); };
  const now = () => new Date("2027-01-02T10:00:00.5Z");
  assert.deepEqual(await fillFile(folder, "new.md", { ask, now }), [{ asked: "Sum up [[talk]]", model: "claude-opus-5-6" }, { asked: "And this", model: "claude-opus-5-6" }]);
  const sign = "[= claude-opus-5-6, 2027-01-02T10:00:00Z]";
  assert.equal(await readFile(path.join(folder, "posts/new.md"), "utf8"),
    `---\nstate: draft\n---\nBefore.\n\n[TK]\nSum up [[talk]]\n${sign}\nText 1.\n[/TK]\n\n[TK]\nKept\n[=]\nAs it was.\n[/TK]\n\n[TK]\nAnd this\n${sign}\nText 2.\n[/TK]\n`);
  assert.match(requests[0], /What I said\.[^]*A note in the talk/);
  assert.doesNotMatch(requests[0], /Not ready/);
  assert.match(requests[1], /Text 1\./);
  assert.deepEqual(await fillFile(folder, "new.md", { ask }), []);
  assert.equal(requests.length, 2);
});

test("a gap that cannot be filled keeps what was filled before it", async () => {
  const folder = await folderWith({ "new.md": "[TK]\nOne\n[/TK]\n\n[TK]\nFrom [[nowhere]]\n[/TK]\n" });
  const heard = [];
  await assert.rejects(fillFile(folder, "new.md", { ask: async () => said("Done."), onFilled: (filled) => heard.push(filled.length) }), /There is no post “nowhere”/);
  assert.deepEqual(heard, [1]);
  assert.match(await readFile(path.join(folder, "posts/new.md"), "utf8"), /Done\./);
  await assert.rejects(fillFile(folder, "../settings.json", { ask: said }), /There is no readable post/);
});

test("the command fills a gap, writes the message of the commit, and keeps other keys from Claude Code", async () => {
  const folder = await folderWith({ "new.md": "[TK]\nSay it\n[/TK]\n" });
  const program = path.join(folder, "claude");
  await writeFile(program, `#!/usr/bin/env node\nlet text = "";\nprocess.stdin.on("data", (part) => { text += part; }).on("end", () => {\n  const answer = text.includes("Say it") && !process.env.GH_TOKEN ? "Said with " + process.env.CLAUDE_CODE_OAUTH_TOKEN : "CANNOT: no";\n  console.log(JSON.stringify({ type: "result", result: "<passage>" + answer + "</passage>" }));\n});\n`);
  await chmod(program, 0o755);
  const message = path.join(folder, "message.txt");
  const env = { ...process.env, BLYG_SOURCE: folder, BLYG_MESSAGE: message, CLAUDE: program, CLAUDE_CODE_OAUTH_TOKEN: "t", GH_TOKEN: "secret" };
  await promisify(execFile)(process.execPath, [fileURLToPath(new URL("../bin/blygoth.js", import.meta.url)), "fill", "new.md"], { env });
  assert.match(await readFile(path.join(folder, "posts/new.md"), "utf8"), /Said with t/);
  assert.equal(await readFile(message, "utf8"), "Fill a gap in new.md\n\nInstruction: “Say it”\nModel: claude\n");
  await mkdir(path.join(folder, "data"));
  await writeFile(path.join(folder, "posts/new.md"), "[TK]\nDraw it\n[/TK]\n");
  await assert.rejects(promisify(execFile)(process.execPath, [fileURLToPath(new URL("../bin/blygoth.js", import.meta.url)), "fill", "new.md"], { env: { ...env, GITHUB_RUN_ID: "7" } }), /no/);
  assert.deepEqual(JSON.parse(await readFile(path.join(folder, "data/filling.json"), "utf8")), { run: "7", reason: "no" });
  await assert.rejects(askClaude("", { env: {}, program: path.join(folder, "none") }), /ENOENT/);
});
