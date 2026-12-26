// Plain JSON files in one folder, written so that a stopped run never leaves
// half a file behind.
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const SAFE_NAME = /^[\w.-]+(?:\/[\w.-]+)*$/;

export function createStore(root) {
  const locate = (name, extension = "json") => {
    if (!SAFE_NAME.test(name) || name.split("/").includes("..")) throw new Error(`Bad file name: ${name}`);
    return path.join(root, `${name}.${extension}`);
  };
  return {
    async read(name, fallback = null) {
      try {
        return JSON.parse(await readFile(locate(name), "utf8"));
      } catch (error) {
        if (error.code === "ENOENT") return fallback;
        throw new Error(`Cannot read ${name}: ${error.message}`);
      }
    },
    async write(name, value, extension) {
      const file = locate(name, extension);
      await mkdir(path.dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      await writeFile(temporary, `${JSON.stringify(value, null, 1)}\n`);
      await rename(temporary, file);
    },
    async remove(name) {
      await rm(locate(name), { force: true });
    },
    async list(folder) {
      try {
        const names = await readdir(path.join(root, folder));
        return names.filter((n) => n.endsWith(".json")).map((n) => `${folder}/${n.slice(0, -5)}`).sort();
      } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
      }
    },
  };
}

/** Run `work` over `items`, at most `limit` at a time. */
export async function eachLimited(items, limit, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}
