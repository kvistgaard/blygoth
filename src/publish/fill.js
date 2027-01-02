// Lets Claude Code write the open gaps of a post, for the button on the reading
// page. The Fill workflow runs it. What is asked is the same as in Obsidian.
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { CLAUDE_WORDS, answerIn, changesFor, examplesFrom, gapsIn, readable, requestFor, sourcesOf, stepIn } from "../obsidian/fill.js";
import { linkerFor } from "./post.js";
import { readPosts } from "./sources.js";

const LIMIT = 10 * 60 * 1000;
/** What Claude Code may know of its surroundings: not the keys of the workflow, except its own. */
const KNOWN = ["PATH", "HOME", "LANG", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_BASE_URL", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"];

/** What Claude Code prints for a request. `onStep` hears what it does. */
export function askClaude(request, { env, onStep = () => {}, program = env.CLAUDE ?? "claude" }) {
  return new Promise((done, fail) => {
    const claude = spawn(program, CLAUDE_WORDS, { cwd: tmpdir(), env: Object.fromEntries(KNOWN.filter((name) => env[name]).map((name) => [name, env[name]])) });
    const limit = setTimeout(() => claude.kill(), LIMIT);
    let output = "";
    let line = "";
    let trouble = "";
    claude.stdout.setEncoding("utf8").on("data", (part) => {
      output += part;
      const lines = (line + part).split("\n");
      line = lines.pop();
      for (const step of lines.map(stepIn)) if (step) onStep(step);
    });
    claude.stderr.setEncoding("utf8").on("data", (part) => { trouble += part; });
    claude.on("error", (error) => {
      clearTimeout(limit);
      fail(error);
    });
    claude.on("close", (code, signal) => {
      clearTimeout(limit);
      if (signal) fail(new Error("Claude took longer than ten minutes"));
      else if (output.trim()) done(output);
      else fail(new Error(trouble.trim().slice(0, 300) || `Claude Code ended with the code ${code}`));
    });
    claude.stdin.on("error", () => {}); // The reason is told at the close.
    claude.stdin.end(request);
  });
}

/**
 * Fills the open gaps of `posts/<file>`, one after another, and makes the post
 * a draft. Gaps that have a passage stay as they are, so a second run does
 * nothing. `ask(request)` gives what Claude Code printed, and `onFilled` hears
 * after each gap which ones were filled, as `{ asked, model }`.
 */
export async function fillFile(folder, file, { ask, onFilled = () => {}, now = () => new Date() }) {
  const { posts } = await readPosts(folder);
  const all = [...posts.values()];
  const textOf = (post) => readFile(path.join(folder, "posts", post.file), "utf8");
  const own = all.find((post) => post.file === file);
  // The name comes from outside, so it is only looked for among the files that are there.
  if (!own) throw new Error(`There is no readable post ${file}`);
  const { target } = linkerFor(all);

  async function sourceFor(name) {
    if (!name) throw new Error("Name a post between [[ and ]], or take them out");
    const post = posts.get(target(name));
    if (!post) throw new Error(`There is no post “${name}”`);
    const notes = all.filter((other) => other.thread === post.id && other.state === "publish" && other !== own);
    return { name, text: (await Promise.all([post, ...notes].map(async (one) => readable(await textOf(one))))).join("\n\n") };
  }
  // The newest first, by the day in the name of the file.
  const online = all.filter((post) => post !== own && post.state === "publish").sort((a, b) => /^\d{4}-/.test(b.file) - /^\d{4}-/.test(a.file) || b.file.localeCompare(a.file));
  const examples = examplesFrom(await Promise.all(online.slice(0, 40).map(textOf)));

  const filled = [];
  for (;;) {
    const text = await textOf(own);
    const gap = gapsIn(text).find(({ written }) => !written);
    if (!gap) return filled;
    if (!gap.asked) throw new Error("Write between [TK] and [/TK] what you want");
    const sources = [];
    for (const name of sourcesOf(gap.asked)) sources.push(await sourceFor(name));
    const answer = answerIn(await ask(requestFor(text, gap, sources, examples)));
    const changes = changesFor(text, gap, { ...answer, at: now().toISOString().replace(/\.\d+Z$/, "Z") });
    await writeFile(path.join(folder, "posts", own.file), changes.reverse().reduce((whole, { from, to, text: words }) => whole.slice(0, from) + words + whole.slice(to), text));
    filled.push({ asked: gap.asked, model: answer.model });
    await onFilled(filled);
  }
}
