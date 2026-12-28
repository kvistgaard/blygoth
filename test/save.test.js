import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SAVE = fileURLToPath(new URL("../scripts/save.sh", import.meta.url));

test("a post saved by someone else during a run does not stop the run", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "blygoth-save-"));
  const [server, bot, other] = ["server.git", "bot", "other"].map((name) => path.join(root, name));
  const git = (folder, ...args) => execFileSync("git", ["-C", folder, "-c", "user.name=Me", "-c", "user.email=me@me.example", ...args], { encoding: "utf8", stdio: "pipe" });
  git(root, "init", "--quiet", "--bare", "--initial-branch=main", server);
  git(root, "clone", "--quiet", server, bot);
  git(bot, "checkout", "--quiet", "-B", "main");
  for (const folder of ["posts", "data"]) await mkdir(path.join(bot, folder));
  await writeFile(path.join(bot, "posts/a.md"), "a\n");
  await writeFile(path.join(bot, "data/published.json"), "1\n");
  git(bot, "add", ".");
  git(bot, "commit", "--quiet", "-m", "Start");
  git(bot, "push", "--quiet", "-u", "origin", "main");
  git(root, "clone", "--quiet", server, other);
  await writeFile(path.join(other, "posts/new.md"), "new\n");
  git(other, "add", ".");
  git(other, "commit", "--quiet", "-m", "Someone else");
  git(other, "push", "--quiet");

  await writeFile(path.join(bot, "posts/a.md"), "a with its id\n");
  await writeFile(path.join(bot, "data/published.json"), "2\n");
  execFileSync("bash", [SAVE, bot, "posts", "Record new ids"], { stdio: "pipe" });
  assert.equal(git(server, "show", "main:posts/a.md"), "a with its id\n");
  assert.equal(git(server, "show", "main:posts/new.md"), "new\n");
  assert.equal(await readFile(path.join(bot, "data/published.json"), "utf8"), "2\n");
});
