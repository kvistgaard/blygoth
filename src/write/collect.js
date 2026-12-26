// From issues on GitHub to post files, and back: an answer under each issue
// that says what became of it. Every run compares everything that changed since
// the last one, so nothing is lost when GitHub drops a run.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { contentHash, pageOf } from "../blyg/item.js";
import { shortened } from "../publish/html.js";
import { PostError } from "../publish/markdown.js";
import { nameOf } from "../publish/metadata.js";
import { formatPost, newId, parsePost } from "../publish/sources.js";
import { readComment, readForm } from "./form.js";
import { takePictures } from "./pictures.js";

/**
 * `entries` maps each issue and comment to its post and to the text last seen;
 * `waiting` lists what has to be answered; `answers` the answers given.
 */
const read = (store) => store.read("written", { since: null, entries: {}, waiting: {}, answers: {} });

const fileOf = (folder, id) => path.join(folder, "posts", `${id}.md`);

/** Only what the owner of the repository wrote counts. */
export async function collect({ api, owner, folder, store, fetchUrl }) {
  const written = await read(store);
  const { entries, waiting } = written;
  let count = 0;

  async function take({ key, number, seen, body_html, post }) {
    const known = entries[key];
    if (known?.seen === seen) return;
    const id = known?.id ?? newId();
    entries[key] = { id, seen };
    const answer = waiting[number] ??= { posts: [], problems: [] };
    try {
      if (!post.state) throw new PostError("“What to do” must be Publish now, Save as draft or Withdraw");
      const before = await readFile(fileOf(folder, id), "utf8").then((source) => parsePost(id, source)).catch(() => ({}));
      const text = await takePictures({ text: post.text, html: body_html, folder, fetchUrl });
      const body = post.title ? `# ${post.title}\n\n${text}` : text;
      if (!body.trim() && post.state !== "withdrawn") throw new PostError("There is no text yet");
      // What the forms do not ask stays as it was.
      const source = formatPost({ ...before, ...post, networks: post.networks ?? before.networks ?? post.firstNetworks, body });
      parsePost(id, source);
      await mkdir(path.join(folder, "posts"), { recursive: true });
      await writeFile(fileOf(folder, id), source);
      if (!answer.posts.includes(id)) answer.posts.push(id);
      count += 1;
    } catch (error) {
      if (!(error instanceof PostError)) throw error;
      answer.problems.push(error.message);
    }
  }

  function refuse(key, number, seen, message) {
    if (entries[key]?.seen === seen) return;
    entries[key] = { seen };
    (waiting[number] ??= { posts: [], problems: [] }).problems.push(message);
  }

  const byOwner = ({ user }) => user?.login?.toLowerCase() === owner.toLowerCase();
  for (const issue of await api.issues({ author: owner, since: written.since })) {
    if (issue.pull_request || !byOwner(issue)) continue;
    const { number, body_html } = issue;
    const key = `issue/${number}`;
    const form = readForm(issue.body);
    if (!form) {
      refuse(key, number, contentHash("no form"), "This was not written with one of the two forms, so it is not a post");
      continue;
    }
    const title = form.kind === "thread" ? issue.title.replace(/\s+/g, " ").trim() : null;
    await take({ key, number, body_html, seen: contentHash(`${title ?? ""}\n${issue.body}`), post: { ...form, title } });

    for (const comment of issue.comments ? await api.comments(number) : []) {
      if (!byOwner(comment)) continue;
      const commentKey = `comment/${comment.id}`;
      const seen = contentHash(comment.body ?? "");
      if (form.kind !== "thread") {
        refuse(commentKey, number, seen, "Only comments on a thread are published. To change this note, edit its text above");
        continue;
      }
      await take({
        key: commentKey, number, seen, body_html: comment.body_html,
        // Ticking a network later is about the thread, not about notes that are already out.
        post: { ...readComment(comment.body), kind: "fragment", thread: entries[key].id, firstNetworks: form.networks },
      });
    }
    written.since = issue.updated_at;
  }
  await store.write("written", written);
  return count;
}

/**
 * Tell the author what became of each post. `documents` is null while
 * publishing is switched off; `problems` maps posts to what is wrong with them.
 */
export async function answer({ api, folder, store, documents, problems = {}, labels }) {
  const written = await read(store);
  for (const [number, { posts, problems: refused }] of Object.entries(written.waiting)) {
    const lines = refused.map((message) => `**Not published.** ${message}.`);
    for (const id of posts) {
      const post = parsePost(id, await readFile(fileOf(folder, id), "utf8"));
      const doc = documents?.get(id);
      const online = doc && doc.kind !== "withdrawn";
      const name = post.thread ? `“${doc && online ? nameOf(doc, labels) : shortened(post.body.split("\n")[0], 40)}”: ` : "";
      if (problems[id]) lines.push(`**Not published.** ${name}${problems[id]}.`);
      else if (post.state === "draft") lines.push(`${name}Saved as a draft.${online ? " What is online stays as it was." : ""}`);
      else if (!documents) lines.push(`${name}Saved. Publishing is switched off, so nothing is online yet.`);
      else if (post.state === "withdrawn") lines.push(`${name}${doc ? "Withdrawn." : "Not online."}`);
      else if (online) lines.push(`${name}Online at ${pageOf(doc)}${doc.version > 1 ? `, version ${doc.version}` : ""}. The site may need a minute to show it.`);
      else lines.push(`**Not published.** ${name}Something went wrong. The Actions page of this repository says what.`);
      if (/!\[\s*\]\(/.test(post.body)) lines.push("A picture has no description. Write one between the square brackets, or after `alt=`, for people who cannot see it.");
      if (online && written.entries[`issue/${number}`]?.id === id && post.kind === "fragment") await api.rename(number, nameOf(doc, labels));
    }
    // One answer per issue, always the last thing in it.
    if (written.answers[number]) await api.removeAnswer(written.answers[number]);
    written.answers[number] = (await api.answer(number, lines.join("\n\n"))).id;
    delete written.waiting[number];
    await store.write("written", written);
  }
}
