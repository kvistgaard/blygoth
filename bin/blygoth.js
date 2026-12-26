#!/usr/bin/env node
// Everything blygoth does, from a terminal or a timed job.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sendAlerts } from "../src/alerts/alerts.js";
import { createKeys } from "../src/alerts/push.js";
import { parseManifest } from "../src/blyg/origin.js";
import { checkMentions } from "../src/mentions/check.js";
import { webmentionIo } from "../src/mentions/inbox.js";
import { describeOwnBlyg } from "../src/mentions/verify.js";
import { createFetcher } from "../src/net/fetch.js";
import { publish, readPublished } from "../src/publish/publish.js";
import { readPosts, readSettings, startPost } from "../src/publish/sources.js";
import { checkAll, follow, subscriptions, unfollow, writeTimeline } from "../src/reader/sync.js";
import { clientsFrom, liveCheck, share } from "../src/share.js";
import { createStore } from "../src/store.js";
import { answer, collect } from "../src/write/collect.js";
import { github } from "../src/write/github.js";

/** The other posts were published; the job still ends as failed, so that it is noticed. */
const SOME_POSTS_FAILED = 3;

const USAGE = `Usage:
  blygoth follow <address>   follow a blyg, one of its public lists, or an RSS or Atom feed
  blygoth unfollow <key>     stop following, and delete the stored posts
  blygoth list               show what is followed
  blygoth check              fetch new posts and look for mentions of your own
  blygoth keys               make a key pair for phone alerts
  blygoth new [thread]       start a note, or a note that belongs to a thread
  blygoth new --thread       start a thread
  blygoth publish            write what changed in the posts to BLYG_FOLDER
  blygoth collect            turn what you wrote in issues on GitHub into posts
  blygoth answer             say under each issue what became of it
  blygoth share              send copies and mentions of posts that are online

Environment:
  BLYG_DATA               folder for everything stored (default: ./data)
  BLYG_SOURCE             folder with settings.json, posts/ and pictures/ (default: .)
  BLYG_FOLDER             your published blyg on this computer; needed for publishing and mentions
  WEBMENTION_IO_TOKEN     optional; also collects mentions from webmention.io
  PUSH_PUBLIC_KEY         optional, all three together: phone alerts for new mentions
  PUSH_PRIVATE_KEY        keep this one secret
  PUSH_CONTACT            your address for push services, https: or mailto:
  GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER
                          for collect and answer; GitHub sets the last two
  SHARE_WAIT              seconds to wait for new posts to come online (default: 0)
  BLUESKY_HANDLE, BLUESKY_APP_PASSWORD, MASTODON_SERVER, MASTODON_TOKEN,
  BUFFER_API_KEY          accounts to send copies to; leave out what you do not use`;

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
  const { events, problems, warnings } = await publish({ folder: sourceOf(env), output: outputOf(env), store });
  for (const { id, version, kind } of events) console.log(`${kind === "withdrawn" ? "Withdrew" : "Published"} ${id}, version ${version}`);
  for (const { id, message } of warnings) console.error(`Note on ${id}: ${message}`);
  for (const { id, message } of problems) console.error(`Not published: ${id}: ${message}`);
  if (problems.length) process.exitCode = SOME_POSTS_FAILED;
}

async function shareNow({ store, fetchUrl, env }) {
  const source = sourceOf(env);
  const { documents } = await readPublished(outputOf(env));
  const { copies, mentions } = await share({
    documents, posts: (await readPosts(source)).posts, settings: await readSettings(source),
    clients: clientsFrom(env), store, fetchUrl,
    isLive: liveCheck({ fetchUrl, waitMs: Number(env.SHARE_WAIT ?? 0) * 1000 }),
  });
  for (const { id, network, action, ok, url, message, final, byHand, note } of copies) {
    if (ok) console.log([`${network}: ${action} ${id}`, url, byHand, note].filter(Boolean).join(" – "));
    else console.error(`${network}: could not ${action} ${id}: ${message}${final ? "" : " (will try again)"}`);
  }
  for (const { id, to, state, problem } of mentions) console.log(`Mention from ${id} to ${to}: ${state}${problem ? ` (${problem})` : ""}`);
}

function issuesOf(env) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY || !env.GITHUB_REPOSITORY_OWNER) throw new Error("GITHUB_TOKEN, GITHUB_REPOSITORY and GITHUB_REPOSITORY_OWNER are needed");
  return github({ token: env.GITHUB_TOKEN, repository: env.GITHUB_REPOSITORY, api: env.GITHUB_API_URL });
}

async function collectNow({ store, fetchUrl, env }) {
  const count = await collect({ api: issuesOf(env), owner: env.GITHUB_REPOSITORY_OWNER, folder: sourceOf(env), store, fetchUrl });
  console.log(`${count} posts written or changed`);
}

async function answerNow({ store, env }) {
  const documents = env.BLYG_FOLDER ? (await readPublished(env.BLYG_FOLDER)).documents : null;
  const { labels } = await readSettings(sourceOf(env));
  await answer({ api: issuesOf(env), folder: sourceOf(env), store, documents, problems: await store.read("problems", {}), labels });
}

async function check({ store, fetchUrl, env }) {
  const changes = await checkAll({ store, fetchUrl });
  const timeline = await writeTimeline({ store });
  console.log(`${changes.length} changed posts, ${timeline.length} in the timeline`);
  const followed = await subscriptions(store);
  for (const { title, problem } of followed) if (problem) console.error(`${title}: ${problem}`);

  if (!env.BLYG_FOLDER) return;
  const own = await ownBlyg(env);
  const inbox = env.WEBMENTION_IO_TOKEN
    ? webmentionIo({ token: env.WEBMENTION_IO_TOKEN, domain: new URL(own.origin).hostname, fetchUrl })
    : null;
  const mentions = await checkMentions({ store, own, fetchUrl, inbox, changes, followed });
  for (const { class: kind, relation, source } of mentions) {
    console.log(`New ${kind} (${relation}) from ${source.page ?? source.origin}`);
  }

  if (!env.PUSH_PUBLIC_KEY || !env.PUSH_PRIVATE_KEY || !env.PUSH_CONTACT) return;
  const { sent, problems } = await sendAlerts({
    store, keys: { publicKey: env.PUSH_PUBLIC_KEY, privateKey: env.PUSH_PRIVATE_KEY, contact: env.PUSH_CONTACT },
  });
  if (sent) console.log(`Sent ${sent} alert${sent === 1 ? "" : "s"}`);
  for (const problem of problems) console.error(`Alert not sent: ${problem}`);
}

async function main([command, argument], env) {
  const context = { store: createStore(env.BLYG_DATA ?? "data"), fetchUrl: createFetcher(), env };
  if (command === "follow" && argument) {
    const { key, type, title } = await follow(argument, context);
    console.log(`Following ${title} (${type}, ${key})`);
  } else if (command === "unfollow" && argument) {
    if (!(await subscriptions(context.store)).some((s) => s.key === argument)) throw new Error(`Nothing followed as ${argument}`);
    await unfollow(argument, context);
  } else if (command === "list") {
    for (const { key, type, title } of await subscriptions(context.store)) console.log(`${key}  ${type}  ${title}`);
  } else if (command === "keys") {
    const { publicKey, privateKey } = createKeys();
    console.log(`PUSH_PUBLIC_KEY=${publicKey}\nPUSH_PRIVATE_KEY=${privateKey}`);
  } else if (command === "new") {
    console.log(await startPost(sourceOf(env), argument === "--thread" ? { kind: "thread" } : { thread: argument ?? null }));
  } else if (command === "publish") {
    await publishNow(context);
  } else if (command === "collect") {
    await collectNow(context);
  } else if (command === "answer") {
    await answerNow(context);
  } else if (command === "share") {
    await shareNow(context);
  } else if (command === "check") {
    await check(context);
  } else {
    console.error(USAGE);
    process.exitCode = 2;
  }
}

main(process.argv.slice(2), process.env).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
