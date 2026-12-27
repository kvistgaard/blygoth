// Earlier versions of published posts, as the website's repository remembers
// them. They are read only when the author asks to pin one.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { contentHash } from "../blyg/item.js";

const run = promisify(execFile);
const LIMIT = 64 * 1024 * 1024;

/** `output` is the published blyg. Without a repository there is no history. */
export function historyOf(output) {
  const git = async (args, encoding = "utf8") => (await run("git", ["-C", output, ...args], { encoding, maxBuffer: LIMIT })).stdout;
  const commitsOf = async (file) => (await git(["log", "--format=%H", "--", file])).split("\n").filter(Boolean);
  const at = (commit, file, encoding) => git(["show", `${commit}:./${file}`], encoding).catch(() => null);

  /** GitHub's workflows fetch only the newest state, so the rest comes when it is needed. */
  async function deepen() {
    if ((await git(["rev-parse", "--is-shallow-repository"])).trim() !== "true") return false;
    await git(["fetch", "--quiet", "--unshallow"]);
    return true;
  }

  async function search(file, wanted, encoding) {
    for (const commit of await commitsOf(file)) {
      const content = await at(commit, file, encoding);
      const found = content && wanted(content);
      if (found) return found;
    }
    return null;
  }

  async function look(file, wanted, encoding) {
    try {
      return await search(file, wanted, encoding) ?? (await deepen() ? await search(file, wanted, encoding) : null);
    } catch {
      return null; // no repository, or it cannot be reached
    }
  }

  return {
    /** The item document of one version, exactly as it was online, or null. */
    version: ({ id, origin }, { version, at: when }) => look(`items/${id}.json`, (content) => {
      try {
        const doc = JSON.parse(content);
        return doc.id === id && doc.origin === origin && doc.version === version && doc.updated === when
          && doc.content_hash === contentHash(doc.content_md) ? doc : null;
      } catch {
        return null;
      }
    }),
    /** A picture that is no longer online. */
    file: (name) => look(name, (bytes) => bytes, "buffer"),
  };
}
