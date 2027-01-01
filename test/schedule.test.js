import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LOOK_AHEAD, holdBack, momentOf, untilNext, wallTime, wallTimeAt } from "../src/publish/schedule.js";
import { publish } from "../src/publish/publish.js";
import { consoleLines, stateOfPosts, summary } from "../src/publish/report.js";
import { parsePost } from "../src/publish/sources.js";
import { createStore } from "../src/store.js";
import { ME } from "./helpers.js";

const MINUTE = 60_000;
const WAIT = fileURLToPath(new URL("../scripts/wait.sh", import.meta.url));
const SETTINGS = { origin: ME, title: "My blyg", author: { name: "Me", url: ME, id: "https://me.example/#me" }, timezone: "Europe/Paris" };

test("a day and time, as it is written by hand or by Obsidian", () => {
  for (const written of ["2027-01-31 09:00", "2027-01-31 9:00", "2027-01-31T09:00:00", "2027-01-31T09:00"]) assert.equal(wallTime(written), "2027-01-31T09:00");
  for (const wrong of ["2027-02-30 09:00", "2027-01-31", "31.1.2027 09:00", "2027-01-31 24:00", "2027-01-31 09:60", "tomorrow"]) assert.equal(wallTime(wrong), undefined, wrong);
  assert.equal(parsePost(null, "---\nstate: publish\npublish at: \"2027-01-31 09:00\"\n---\nText").publishAt, "2027-01-31T09:00");
  assert.equal(parsePost(null, "---\nstate: publish\npublish at:\n---\nText").publishAt, null);
  assert.throws(() => parsePost(null, "---\nstate: publish\npublish at: soon\n---\nText"), /Write a day and time/);
});

test("the clock of the blyg counts, in summer and in winter", () => {
  const moment = (wall, zone = "Europe/Paris") => new Date(momentOf(wall, zone)).toISOString().slice(0, 16);
  assert.equal(moment("2027-01-31T09:00"), "2027-01-31T08:00");
  assert.equal(moment("2027-07-31T09:00"), "2027-07-31T07:00");
  assert.equal(moment("2027-03-28T01:59"), "2027-03-28T00:59");
  assert.equal(moment("2027-03-28T02:30"), "2027-03-28T01:30", "an hour that does not exist");
  assert.equal(moment("2027-03-28T03:00"), "2027-03-28T01:00");
  assert.equal(moment("2027-10-31T02:30"), "2027-10-31T00:30", "an hour that comes twice");
  assert.equal(moment("2027-10-31T03:00"), "2027-10-31T02:00");
  assert.equal(moment("2027-01-31T09:00", "America/New_York"), "2027-01-31T14:00");
  assert.equal(moment("2027-01-31T09:00", "UTC"), "2027-01-31T09:00");
  assert.equal(wallTimeAt(Date.parse("2027-01-31T23:30Z"), "Europe/Paris"), "2027-02-01T00:30");
});

async function site() {
  const folder = await mkdtemp(path.join(tmpdir(), "blygoth-schedule-"));
  for (const name of ["posts", "pictures", "data"]) await mkdir(path.join(folder, name));
  await writeFile(path.join(folder, "settings.json"), JSON.stringify(SETTINGS));
  const store = createStore(path.join(folder, "data"));
  return {
    folder, store,
    write: (name, head, text) => writeFile(path.join(folder, "posts", `${name}.md`), `---\nstate: publish\n${head}\n---\n${text}\n`),
    run: (time) => publish({ folder, output: path.join(folder, "site"), store, now: Date.parse(time) }),
  };
}

test("a post waits for its time, and so does a change", async () => {
  const { folder, write, run } = await site();
  await write("later", "publish at: 2027-01-31 09:00", "The text");
  const early = await run("2027-01-31T07:59:00Z");
  assert.equal(early.documents.size, 0);
  assert.deepEqual(stateOfPosts(early).posts, [{ file: "later.md", id: null, state: "scheduled", version: null, problem: null, scheduled: "2027-01-31T08:00:00.000Z" }]);
  assert.match(summary(early), /### Scheduled\n\n- \*\*later\*\* goes online on Sunday,? 31 January 2027 at 09:00/);
  assert.doesNotMatch(summary(early), /Drafts/);
  assert.match(consoleLines(early).join("\n"), /Scheduled later, for Sunday/);
  assert.doesNotMatch(await readFile(path.join(folder, "posts/later.md"), "utf8"), /^id:/m);

  const due = await run("2027-01-31T08:00:00Z");
  const [doc] = due.documents.values();
  assert.equal(doc.created, "2027-01-31T08:00:00Z");
  assert.equal(stateOfPosts(due).posts[0].state, "publish");
  assert.equal("scheduled" in stateOfPosts(due).posts[0], false);

  await write("later", `id: ${doc.id}\npublish at: 2027-02-01 09:00`, "The new text");
  const held = await run("2027-01-31T10:00:00Z");
  assert.match(held.documents.get(doc.id).content_md, /The text/);
  assert.equal(held.events.length, 0);
  const changed = await run("2027-02-01T08:00:30Z");
  assert.match(changed.documents.get(doc.id).content_md, /The new text/);
  await write("later", `id: ${doc.id}\nstate: withdrawn\npublish at: 2028-02-01 09:00`, "The new text");
  assert.equal((await run("2027-02-02T08:00:00Z")).documents.get(doc.id).kind, "withdrawn");
});

test("the next post that is due", () => {
  const now = Date.parse("2027-01-31T08:00:00Z");
  const posts = (...entries) => new Map(entries.map(([file, publishAt, state = "publish"]) => [file, { file, publishAt, state }]));
  const next = (list, known = []) => untilNext(list, known, { timezone: "UTC", now });
  assert.equal(next(posts(["a", "2027-01-31T10:00"], ["b", "2027-01-31T08:10"], ["c", "2027-01-31T08:05", "draft"], ["d", null])), 10 * MINUTE);
  assert.equal(next(posts(["a", "2027-02-01T10:00"])), null);
  assert.equal(next(posts(["a", "2027-01-31T11:45"])), LOOK_AHEAD);
  const due = posts(["a", "2027-01-31T08:00"]);
  assert.equal(next(due), 0, "Publish has not seen it yet");
  assert.equal(next(due, [{ file: "a", scheduled: "2027-01-31T08:00:00.000Z" }]), 0);
  assert.equal(next(due, [{ file: "a", state: "publish", problem: "A mistake" }]), null, "it was tried, and is not tried for ever");
  holdBack(due, { timezone: "UTC", now });
  assert.equal(due.get("a").state, "publish");
});

test("the job that waits starts Publish, the next job, or nothing", async () => {
  const { folder } = await site();
  const bin = await mkdtemp(path.join(tmpdir(), "blygoth-gh-"));
  await writeFile(path.join(bin, "gh"), '#!/bin/sh\necho "$@" >> "$0.log"\n');
  await chmod(path.join(bin, "gh"), 0o755);
  const git = (...args) => execFileSync("git", ["-C", folder, "-c", "user.name=Me", "-c", "user.email=me@me.example", ...args], { stdio: "pipe" });
  git("init", "--quiet", "--initial-branch=main");
  git("remote", "add", "origin", folder);
  const started = async (ahead) => {
    const at = wallTimeAt(Date.now() + ahead, SETTINGS.timezone);
    await writeFile(path.join(folder, "posts/a.md"), `---\nstate: publish\npublish at: ${at}\n---\nText\n`);
    git("add", ".");
    git("commit", "--quiet", "--allow-empty", "-m", "Change");
    await writeFile(path.join(bin, "gh.log"), "");
    execFileSync("bash", [WAIT, "0"], { cwd: folder, stdio: "pipe", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: "me/blyg", BLYG_DATA: path.join(folder, "data") } });
    return /workflows\/(\w+)\.yml/.exec(await readFile(path.join(bin, "gh.log"), "utf8"))?.[1];
  };
  assert.equal(await started(-MINUTE), "publish");
  assert.equal(await started(60 * MINUTE), "wait");
  assert.equal(await started(24 * 60 * MINUTE), undefined);
});
