// One file for each request, in assistant/log/: what was asked, what was sent,
// what came back and what was checked. blygoth writes it, never the assistant.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const FOLDER = ["assistant", "log"];
export const hashOf = (text) => createHash("sha256").update(text.normalize("NFC").replace(/\r\n?/g, "\n").trim(), "utf8").digest("hex");
const fileOf = (folder, name) => path.join(folder, ...FOLDER, `${name}.md`);

/** Text as it was, in a block that the text itself cannot end. */
function verbatim(text) {
  const longest = Math.max(3, ...[...text.matchAll(/~+/g)].map(([run]) => run.length + 1));
  return `${"~".repeat(longest)}text\n${text}\n${"~".repeat(longest)}`;
}

const cell = (text) => String(text).replace(/\s+/g, " ").replaceAll("|", "\\|");
const table = (head, rows) => [head, head.map(() => "---"), ...rows].map((row) => `| ${row.map(cell).join(" | ")} |`).join("\n");

const checks = (results) => table(["Rule", "Result", "Found"], results.map(({ rule, ok, found }) => [rule, ok ? "kept" : "**broken**", found]));

function opinionPart({ free, opinion }) {
  if (!free.length) return "Every line of the request is a rule that was checked above.";
  if (opinion.problem) return `There is no second opinion: ${opinion.problem}\n\nFor you to judge:\n\n${free.map((line) => `- ${line}`).join("\n")}`;
  return `An AI's opinion, not a check. For you to judge:\n\n${table(["Instruction", "Opinion", "Words in the passage", "Why"],
    opinion.entries.map(({ line, verdict, words, why, isThere }) => [line, verdict, words ? `“${words}”${isThere ? "" : " (**not in the passage**)"}` : "", why]))}`;
}

/** Write the record of a request. `attempts` are the answers in order, the last one decides. */
export async function writeRecord(folder, name, { post, at, instruction, attempts, sources, free, opinion, key, kept, cost }) {
  const { passage, model } = attempts.at(-1);
  const facts = {
    post: `"[[${post}]]"`, asked: at, result: kept ? "written" : "refused", model: model ?? "unknown",
    sources: JSON.stringify(sources.map(({ reference }) => reference)), request: key,
    ...(kept && { passage: hashOf(passage) }),
  };
  const parts = [
    `---\n${Object.entries(facts).map(([key, value]) => `${key}: ${value}`).join("\n")}\n---`,
    kept ? "The passage was put into the post, and the post was set to draft. Nothing else in its file changed."
      : "Nothing was put into the post, because a rule was broken twice. Change the request to try again.",
    `## Request\n\n${verbatim(instruction)}`,
    ...attempts.map(({ passage, results }, i) => `## Answer${attempts.length > 1 ? ` ${i + 1}` : ""}\n\n${verbatim(passage)}\n\n${checks(results)}`),
    ...(kept ? [`## Instructions that code cannot check\n\n${opinionPart({ free, opinion })}`] : []),
    `## Everything that was sent\n\nClaude Code passes this on to the model and may add text of its own.${cost === null ? "" : ` At API prices the calls would cost about $${cost.toFixed(2)}.`}`,
    ...[...attempts.map(({ sent, raw }, i) => [`Writing${attempts.length > 1 ? `, attempt ${i + 1}` : ""}`, sent, raw]), ...(opinion?.sent ? [["Second opinion", opinion.sent, opinion.raw]] : [])]
      .map(([title, sent, raw]) => `### ${title}\n\nSystem prompt:\n\n${verbatim(sent.system)}\n\nMessage:\n\n${verbatim(sent.prompt)}\n\nAnswer as it came:\n\n${verbatim(raw ?? "(none)")}`),
  ];
  await mkdir(path.join(folder, ...FOLDER), { recursive: true });
  // Never over an earlier record.
  await writeFile(fileOf(folder, name), `${parts.join("\n\n")}\n`, { flag: "wx" });
}

function factsOf(text) {
  const [, head = ""] = /^---\n([\s\S]*?)\n---\n/.exec(text.replaceAll("\r\n", "\n")) ?? [];
  const facts = Object.fromEntries(head.split("\n").map((line) => /^(\w+): (.*)$/.exec(line)?.slice(1)).filter(Boolean));
  let sources = [];
  try {
    sources = JSON.parse(facts.sources ?? "[]");
  } catch { /* edited by hand */ }
  return { ...facts, sources: Array.isArray(sources) ? sources : [] };
}

async function read(folder, name) {
  try {
    return await readFile(fileOf(folder, name), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/** What readers may know about these passages, by the name of the record. */
export async function recordsFor(folder, names) {
  const records = new Map();
  for (const name of new Set(names)) {
    const text = name && await read(folder, name);
    if (!text) continue;
    const { model, asked, sources } = factsOf(text);
    records.set(name, { sources, model: model === "unknown" ? null : model, at: asked });
  }
  return records;
}

/** The requests that were refused, so that the same one is not asked again and again. */
export async function refusedRequests(folder) {
  const names = await readdir(path.join(folder, ...FOLDER)).catch(() => []);
  const refused = new Map();
  for (const file of names.filter((file) => file.endsWith(".md"))) {
    const name = file.slice(0, -3);
    const { result, request } = factsOf(await read(folder, name));
    if (result === "refused") refused.set(request, name);
  }
  return refused;
}

/** Add to a record that its passage went online, and what the author made of it. */
export async function recordPublication(folder, name, { version, at, passage, commit }) {
  const text = await read(folder, name);
  if (!text) return;
  const { passage: written, published } = factsOf(text);
  const hash = hashOf(passage);
  if (published === hash) return;
  const said = `\n## Published in version ${version}\n\n${at}${commit ? `, from commit ${commit}` : ""}. `;
  const story = hash === written ? "The passage is as the assistant wrote it."
    : `The author changed the passage:\n\n${verbatim(passage)}`;
  const facts = text.replace(/^published: .*\n/m, "").replace(/\n---\n/, `\npublished: ${hash}\n---\n`);
  await writeFile(fileOf(folder, name), `${facts}${said}${story}\n`);
}
