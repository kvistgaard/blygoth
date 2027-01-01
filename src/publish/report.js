// What a run did, for a person: in a terminal, and on the page of a run on GitHub.
import { pageOf } from "../blyg/item.js";

const nameOf = (id, posts) => posts.get(id)?.name ?? id;
const drafts = ({ posts }) => [...posts.values()].filter((post) => post.state === "draft" && !post.waitsUntil);
/** Such as “Sunday 31 January 2027 at 09:00”. */
const dayAndTime = (time, { language, timezone: timeZone }) =>
  new Intl.DateTimeFormat(language === "en" ? "en-GB" : language, { timeZone, dateStyle: "full", timeStyle: "short" }).format(time);
const scheduled = ({ posts }) => [...posts.values()].filter(({ waitsUntil }) => waitsUntil).sort((a, b) => a.waitsUntil - b.waitsUntil);
const sentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);

const NEW_HOPPER = "private until its file in `hoppers` says `state: public`. If the name is misspelt, correct it in the post";

export function consoleLines({ events, pinned, problems, warnings, posts, settings, newHoppers = [] }) {
  return [
    ...events.map(({ id, version, kind }) => `${kind === "withdrawn" ? "Withdrew" : "Published"} ${nameOf(id, posts)}, version ${version}`),
    ...pinned.map(({ id, version }) => `Pinned ${nameOf(id, posts)}, version ${version}: it stays online for good`),
    ...scheduled({ posts }).map(({ name, waitsUntil }) => `Scheduled ${name}, for ${dayAndTime(waitsUntil, settings)}`),
    ...newHoppers.map((name) => `New hopper ${name}: ${NEW_HOPPER}`),
    ...warnings.map(({ id, message }) => `Note on ${id}: ${message}`),
    ...problems.map(({ id, message }) => `Not published: ${id}: ${message}`),
  ];
}

/**
 * The same for other programs: every post file with the state written in it,
 * the version that is online, and what is wrong. `state` and `id` are null
 * where the file could not be used. It says how things are and not what this
 * run did, so a second run does not change it. A new post gets its id when it
 * is published; until then its `id` is null, and a new draft is left out unless
 * something is wrong with it, so that saving a draft changes nothing here.
 * `scheduled` is the moment for which a post waits, and its state then "scheduled".
 */
export function stateOfPosts({ posts, problems, documents }) {
  const entries = [...posts.values()].map(({ id, name, file, state, isNew, waitsUntil }) => ({
    file, id: isNew && !documents.has(id) ? null : id, state: waitsUntil ? "scheduled" : state, version: documents.get(id)?.version ?? null,
    problem: problems.find((problem) => problem.id === name)?.message ?? null,
    ...(waitsUntil && { scheduled: new Date(waitsUntil).toISOString() }),
  })).filter(({ id, state, problem }) => id || state !== "draft" || problem);
  const unusable = problems.filter(({ file }) => file)
    .map(({ file, message }) => ({ file, id: null, state: null, version: null, problem: message }));
  return { posts: [...entries, ...unusable].sort((a, b) => (a.file < b.file ? -1 : 1)) };
}

const escaped = (text) => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

/** GitHub shows these beside the run and in the file. */
export function annotations({ problems, warnings }) {
  const line = (level) => ({ id, message }) =>
    `::${level} file=${id.startsWith("hoppers/") ? "" : "posts/"}${escaped(id).replaceAll(",", "%2C").replaceAll(":", "%3A")}.md::${escaped(sentence(`${id}: ${message}`))}`;
  return [...problems.map(line("error")), ...warnings.map(line("warning"))];
}

export function summary(result, { trial = false } = {}) {
  const { events, pinned, problems, warnings, posts, documents, newHoppers = [] } = result;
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
    list("New hoppers", newHoppers.map((name) => `**${name}**: ${NEW_HOPPER}.`)),
    list("Withdrawn", gone.map(({ id }) => page(id))),
    list("Scheduled", scheduled(result).map(({ name, waitsUntil }) => `**${name}** goes online on ${dayAndTime(waitsUntil, result.settings)}`)),
    list("Drafts", drafts(result).map(({ name }) => `**${name}**: write \`state: publish\` at the top when it is ready`)),
    list("Good to know", warnings.map(({ id, message }) => `**${id}**: ${sentence(message)}`)),
  ].join("");
  return `${trial ? "Publishing is switched off, so nothing went online.\n\n" : ""}${parts || "Nothing changed.\n\n"}`;
}
