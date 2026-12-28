// What a run did, for a person: in a terminal, and on the page of a run on GitHub.
import { pageOf } from "../blyg/item.js";

const nameOf = (id, posts) => posts.get(id)?.name ?? id;
const drafts = ({ posts }) => [...posts.values()].filter((post) => post.state === "draft");
const sentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);

export function consoleLines({ events, pinned, problems, warnings, posts }) {
  return [
    ...events.map(({ id, version, kind }) => `${kind === "withdrawn" ? "Withdrew" : "Published"} ${nameOf(id, posts)}, version ${version}`),
    ...pinned.map(({ id, version }) => `Pinned ${nameOf(id, posts)}, version ${version}: it stays online for good`),
    ...warnings.map(({ id, message }) => `Note on ${id}: ${message}`),
    ...problems.map(({ id, message }) => `Not published: ${id}: ${message}`),
  ];
}

/**
 * The same for other programs: every post file with the state written in it,
 * the version that is online, and what is wrong. `state` and `id` are null
 * where the file could not be used. It says how things are and not what this
 * run did, so a second run does not change it.
 */
export function stateOfPosts({ posts, problems, documents }) {
  const entries = [...posts.values()].map(({ id, name, file, state }) => ({
    file, id, state, version: documents.get(id)?.version ?? null,
    problem: problems.find((problem) => problem.id === name)?.message ?? null,
  }));
  const unusable = problems.filter(({ file }) => file)
    .map(({ file, message }) => ({ file, id: null, state: null, version: null, problem: message }));
  return { posts: [...entries, ...unusable].sort((a, b) => (a.file < b.file ? -1 : 1)) };
}

const escaped = (text) => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

/** GitHub shows these beside the run and in the file. */
export function annotations({ problems, warnings }) {
  const line = (level) => ({ id, message }) =>
    `::${level} file=posts/${escaped(id).replaceAll(",", "%2C").replaceAll(":", "%3A")}.md::${escaped(sentence(`${id}: ${message}`))}`;
  return [...problems.map(line("error")), ...warnings.map(line("warning"))];
}

export function summary(result, { trial = false } = {}) {
  const { events, pinned, problems, warnings, posts, documents } = result;
  const list = (title, lines) => (lines.length ? `### ${title}\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\n` : "");
  const page = (id) => (trial ? `**${nameOf(id, posts)}**` : `[${nameOf(id, posts)}](${pageOf(documents.get(id))})`);
  const shown = events.filter(({ kind }) => kind !== "withdrawn");
  const gone = events.filter(({ kind }) => kind === "withdrawn");
  const parts = [
    list("Not published, because something is wrong", problems.map(({ id, message }) => `**${id}**: ${sentence(message)}`)),
    list(trial ? "Ready to publish" : "Published", shown.map(({ id, kind, version }) =>
      `${page(id)}, ${kind === "thread" ? "a thread" : "a note"}${version > 1 ? `, version ${version}` : ""}`)),
    list(trial ? "Ready to pin" : "Pinned: online for good, and this can't be taken back", pinned.map(({ id, version }) =>
      (trial ? `**${nameOf(id, posts)}**, version ${version}` : `[${nameOf(id, posts)}, version ${version}](${pageOf(documents.get(id))}v${version}/)`))),
    list("Withdrawn", gone.map(({ id }) => page(id))),
    list("Drafts", drafts(result).map(({ name }) => `**${name}**: write \`state: publish\` at the top when it is ready`)),
    list("Good to know", warnings.map(({ id, message }) => `**${id}**: ${sentence(message)}`)),
  ].join("");
  return `${trial ? "Publishing is switched off, so nothing went online.\n\n" : ""}${parts || "Nothing changed.\n\n"}`;
}
