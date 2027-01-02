#!/usr/bin/env node
// Everything blygoth does, from a terminal or a timed job.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { sendAlerts } from "../src/alerts/alerts.js";
import { openIssues, readHidden } from "../src/alerts/issues.js";
import { createKeys } from "../src/alerts/push.js";
import { parseManifest } from "../src/blyg/origin.js";
import { checkMentions } from "../src/mentions/check.js";
import { webmentionIo } from "../src/mentions/inbox.js";
import { EXTENSION, NAME, describeMentions } from "../src/mentions/metadata.js";
import { describeOwnBlyg } from "../src/mentions/verify.js";
import { createFetcher } from "../src/net/fetch.js";
import { askClaude, fillFile } from "../src/publish/fill.js";
import { receive } from "../src/publish/receive.js";
import { publish, readPublished } from "../src/publish/publish.js";
import { annotations, consoleLines, stateOfPosts, summary } from "../src/publish/report.js";
import { holdBack, untilNext } from "../src/publish/schedule.js";
import { readPosts, readSettings, startPost } from "../src/publish/sources.js";
import { quietly } from "../src/quiet.js";
import { changeSaved, refreshSaved } from "../src/reader/saved.js";
import { checkAll, follow, subscriptions, unfollow, writeTimeline } from "../src/reader/sync.js";
import { clientsFrom, connected, liveCheck, share } from "../src/share.js";
import { createStore } from "../src/store.js";

/** The other posts were published; the job still ends as failed, so that it is noticed. */
const SOME_POSTS_FAILED = 3;

const USAGE = `Usage:
  blygoth follow <address>   follow a blyg, one of its public lists, or an RSS or Atom feed
  blygoth unfollow <key>     stop following, and delete the stored posts
  blygoth list               show what is followed
  blygoth save <post>...     keep posts from the reader, named as <key>/<id>
  blygoth unsave <post>...   take posts off the list of saved ones
  blygoth check              fetch new posts and look for mentions of your own
  blygoth keys               make a key pair for phone alerts
  blygoth new [thread]       start a note, or a note that belongs to a thread
  blygoth new --thread       start a thread
  blygoth receive            save the post in POST, if POST_APPROVAL shows that its author approved it
  blygoth fill <file>        let Claude Code write the open gaps of a post
  blygoth publish            write what changed in the posts to BLYG_FOLDER
  blygoth next               show in how many seconds a scheduled post is due, if that is soon
  blygoth share              send copies and mentions of posts that are online

Environment:
  BLYG_DATA               folder for everything stored (default: ./data)
  BLYG_SOURCE             folder with settings.json, posts/ and pictures/ (default: .)
  BLYG_FOLDER             your published blyg on this computer; needed for publishing and mentions
  BLYG_TRIAL              yes: publishing changes no post file
  WEBMENTION_IO_TOKEN     optional; also collects mentions from webmention.io
  PUSH_PUBLIC_KEY         optional, all three together: phone alerts for new mentions
  PUSH_PRIVATE_KEY        keep this one secret
  PUSH_CONTACT            your address for push services, https: or mailto:
  GITHUB_TOKEN, GITHUB_REPOSITORY
                          set by GitHub's workflow; an issue is opened for each mention
  SHARE_WAIT              seconds to wait for new posts to come online (default: 0)
  BLUESKY_HANDLE, BLUESKY_APP_PASSWORD, MASTODON_SERVER, MASTODON_TOKEN,
  DISCORD_WEBHOOKS, NOSTR_PRIVATE_KEY, NOSTR_RELAYS, BUFFER_API_KEY
                          accounts to send copies to; leave out what you do not use`;

const sourceOf = (env) => env.BLYG_SOURCE ?? ".";

function outputOf(env) {
  if (!env.BLYG_FOLDER) throw new Error("BLYG_FOLDER must name the folder of your published blyg");
  return env.BLYG_FOLDER;
}

async function ownBlyg(env) {
  const { origin } = await readSettings(sourceOf(env));
  const manifest = parseManifest(await readFile(path.join(env.BLYG_FOLDER, "blyg.json"), "utf8"));
  if (!manifest) throw new Error(`${env.BLYG_FOLDER} holds no readable blyg.json`);
  const { documents } = await readPublished(env.BLYG_FOLDER);
  return describeOwnBlyg(origin, [...documents.values()], manifest);
}

async function publishNow({ store, env }) {
  const trial = env.BLYG_TRIAL === "yes";
  const result = await publish({ folder: sourceOf(env), output: outputOf(env), store, trial });
  for (const line of consoleLines(result)) console.log(line);
  if (!trial) {
    await store.write("published", stateOfPosts(result));
    await store.write("networks", { connected: connected(env, (await store.read("networks"))?.connected) });
  }
  if (env.GITHUB_ACTIONS && env.BLYG_REPORT !== "no") {
    for (const line of annotations(result)) console.log(line);
    if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, summary(result, { trial }));
  }
  if (result.problems.length) process.exitCode = SOME_POSTS_FAILED;
}

async function shareNow({ store, fetchUrl, env }) {
  const source = sourceOf(env);
  const { documents } = await readPublished(outputOf(env));
  const settings = await readSettings(source);
  const { posts } = await readPosts(source);
  // A change that waits for its time says nothing yet about the copies.
  holdBack(posts, { timezone: settings.timezone, now: Date.now() });
  const { copies, mentions } = await share({
    documents, posts, settings,
    clients: clientsFrom(env, settings), store, fetchUrl,
    isLive: liveCheck({ fetchUrl, waitMs: Number(env.SHARE_WAIT ?? 0) * 1000 }),
  });
  for (const { id, network, action, ok, url, message, final, byHand, note } of copies) {
    if (ok) console.log([`${network}: ${action} ${id}`, url, byHand, note].filter(Boolean).join(" – "));
    else console.error(`${network}: could not ${action} ${id}: ${message}${final ? "" : " (will try again)"}`);
  }
  for (const { id, to, state, problem } of mentions) console.log(`Mention from ${id} to ${to}: ${state}${problem ? ` (${problem})` : ""}`);
}

async function check({ store, fetchUrl, env }) {
  const changes = await checkAll({ store, fetchUrl });
  const timeline = await writeTimeline({ store });
  await refreshSaved({ store, fetchUrl });
  console.log(`${changes.length} changed posts, ${timeline.length} in the timeline`);
  const followed = await subscriptions(store);
  for (const { title, problem } of followed) if (problem) console.error(`${title}: ${problem}`);

  // Before the first post there is nothing that could be mentioned.
  if (!env.BLYG_FOLDER || !existsSync(path.join(env.BLYG_FOLDER, "blyg.json"))) return;
  const own = await ownBlyg(env);
  const inbox = env.WEBMENTION_IO_TOKEN
    ? webmentionIo({ token: env.WEBMENTION_IO_TOKEN, domain: new URL(own.origin).hostname, fetchUrl })
    : null;
  const mentions = await checkMentions({ store, own, fetchUrl, inbox, changes, followed });
  for (const { class: kind, relation, source } of mentions) {
    console.log(`New ${kind} (${relation}) from ${source.page ?? source.origin}`);
  }

  const { document, warnings } = describeMentions((await store.read("mentions")).mentions, own);
  await store.write(NAME, document, EXTENSION);
  for (const warning of warnings) console.error(warning);

  if (env.GITHUB_TOKEN && env.GITHUB_REPOSITORY) {
    const { responses } = await readSettings(sourceOf(env));
    const github = { store, token: env.GITHUB_TOKEN, repository: env.GITHUB_REPOSITORY, api: env.GITHUB_API_URL };
    if (responses) {
      const unread = (await readHidden(github)).problem;
      if (unread) console.error(`The labels of hidden responses were not read: ${unread}`);
    }
    const { opened, problem } = await openIssues({ ...github, own, responses });
    if (opened) console.log(`Opened ${opened} issue${opened === 1 ? "" : "s"}`);
    if (problem) console.error(`Not every mention has an issue yet: ${problem}`);
  }

  if (!env.PUSH_PUBLIC_KEY || !env.PUSH_PRIVATE_KEY || !env.PUSH_CONTACT) return;
  const { sent, problems } = await sendAlerts({
    store, keys: { publicKey: env.PUSH_PUBLIC_KEY, privateKey: env.PUSH_PRIVATE_KEY, contact: env.PUSH_CONTACT },
  });
  if (sent) console.log(`Sent ${sent} alert${sent === 1 ? "" : "s"}`);
  for (const problem of problems) console.error(`Alert not sent: ${problem}`);
}

/** For the job that waits: the seconds until a post is due, or nothing. */
async function showNext({ store, env }) {
  const { timezone } = await readSettings(sourceOf(env));
  const { posts } = await readPosts(sourceOf(env));
  const left = untilNext(posts, (await store.read("published"))?.posts ?? [], { timezone, now: Date.now() });
  if (left !== null) console.log(Math.ceil(left / 1000));
}

/** What the run `run` of the Write workflow kept. */
async function readPart(run) {
  const folder = await mkdtemp(path.join(tmpdir(), "part-"));
  await promisify(execFile)("gh", ["run", "download", run, "--repo", process.env.GITHUB_REPOSITORY, "--name", "part", "--dir", folder]);
  return readFile(path.join(folder, "part.txt"), "utf8");
}

async function main([command, ...names], env) {
  const [argument] = names;
  const context = { store: createStore(env.BLYG_DATA ?? "data"), fetchUrl: createFetcher(), env };
  if (command === "follow" && argument) {
    const { key, type, title } = await follow(argument, context);
    console.log(`Following ${title} (${type}, ${key})`);
  } else if (command === "unfollow" && argument) {
    if (!(await subscriptions(context.store)).some((s) => s.key === argument)) throw new Error(`Nothing followed as ${argument}`);
    await unfollow(argument, context);
  } else if (command === "list") {
    for (const { key, type, title } of await subscriptions(context.store)) console.log(`${key}  ${type}  ${title}`);
  } else if (command === "save" && argument) {
    for (const missing of await changeSaved({ store: context.store, save: names })) console.error(`${missing} is not in the reader`);
  } else if (command === "unsave" && argument) {
    await changeSaved({ store: context.store, remove: names });
  } else if (command === "keys") {
    const { publicKey, privateKey } = createKeys();
    console.log(`PUSH_PUBLIC_KEY=${publicKey}\nPUSH_PRIVATE_KEY=${privateKey}`);
  } else if (command === "new") {
    console.log(await startPost(sourceOf(env), argument === "--thread" ? { kind: "thread" } : { thread: argument ?? null }));
  } else if (command === "receive") {
    const toPublish = await receive(sourceOf(env), JSON.parse(env.POST || "null"), env.POST_APPROVAL, { readPart });
    if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `publish=${toPublish ? "yes" : "no"}\n`);
  } else if (command === "fill" && argument) {
    await fillFile(sourceOf(env), argument, {
      ask: (request) => askClaude(request, { env, onStep: (step) => console.log(step) }),
      // For the commit, also when a later gap goes wrong.
      onFilled: async (filled) => {
        console.log(`Filled: ${filled.at(-1).asked}`);
        if (env.BLYG_MESSAGE) await writeFile(env.BLYG_MESSAGE, `Fill a gap in ${argument}\n\n${filled.map(({ asked, model }) => `Instruction: “${asked}”\nModel: ${model}`).join("\n\n")}\n`);
      },
    }).catch(async ({ message }) => {
      // The reading page tells it to the author.
      if (env.BLYG_MESSAGE) await writeFile(path.join(sourceOf(env), "data/filling.json"), `${JSON.stringify({ run: env.GITHUB_RUN_ID, reason: message })}\n`);
      throw new Error(message);
    });
  } else if (command === "publish") {
    await publishNow(context);
  } else if (command === "share") {
    await shareNow(context);
  } else if (command === "next") {
    await showNext(context);
  } else if (command === "check") {
    // Without posts of your own there may be no settings either.
    const { timezone } = await readSettings(sourceOf(env)).catch(() => ({}));
    await quietly(context.store, () => check(context), { timezone });
  } else {
    console.error(USAGE);
    process.exitCode = 2;
  }
}

main(process.argv.slice(2), process.env).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
