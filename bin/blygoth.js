#!/usr/bin/env node
// Following blygs and feeds, and checking them, from a terminal or a timed job.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { sendAlerts } from "../src/alerts/alerts.js";
import { createKeys } from "../src/alerts/push.js";
import { parseItem } from "../src/blyg/item.js";
import { canonicalOrigin, parseManifest } from "../src/blyg/origin.js";
import { checkMentions } from "../src/mentions/check.js";
import { webmentionIo } from "../src/mentions/inbox.js";
import { describeOwnBlyg } from "../src/mentions/verify.js";
import { createFetcher } from "../src/net/fetch.js";
import { checkAll, follow, subscriptions, unfollow, writeTimeline } from "../src/reader/sync.js";
import { createStore } from "../src/store.js";

const USAGE = `Usage:
  blygoth follow <address>   follow a blyg, one of its public lists, or an RSS or Atom feed
  blygoth unfollow <key>     stop following, and delete the stored posts
  blygoth list               show what is followed
  blygoth check              fetch new posts and look for mentions of your own
  blygoth keys               make a key pair for phone alerts

Environment:
  BLYG_DATA               folder for everything stored (default: ./data)
  BLYG_FOLDER             your published blyg on this computer; needed for mentions
  BLYG_ORIGIN             its public address, e.g. https://example.com/blyg/
  WEBMENTION_IO_TOKEN     optional; also collects mentions from webmention.io
  PUSH_PUBLIC_KEY         optional, all three together: phone alerts for new mentions
  PUSH_PRIVATE_KEY        keep this one secret
  PUSH_CONTACT            your address for push services, https: or mailto:`;

async function ownBlyg(folder, address) {
  const origin = canonicalOrigin(address);
  if (!origin) throw new Error("BLYG_ORIGIN must be the public address of your blyg");
  const manifest = parseManifest(await readFile(path.join(folder, "blyg.json"), "utf8"));
  if (!manifest) throw new Error(`${folder} holds no readable blyg.json`);
  const files = (await readdir(path.join(folder, "items"))).filter((f) => f.endsWith(".json") && f !== "index.json");
  const items = [];
  for (const file of files) {
    const { item, problem } = parseItem(await readFile(path.join(folder, "items", file), "utf8"));
    if (item) items.push(item);
    else console.error(`Skipped ${file}: ${problem}`);
  }
  return describeOwnBlyg(origin, items, manifest);
}

async function check({ store, fetchUrl, env }) {
  const changes = await checkAll({ store, fetchUrl });
  const timeline = await writeTimeline({ store });
  console.log(`${changes.length} changed posts, ${timeline.length} in the timeline`);
  const followed = await subscriptions(store);
  for (const { title, problem } of followed) if (problem) console.error(`${title}: ${problem}`);

  if (!env.BLYG_FOLDER) return;
  const own = await ownBlyg(env.BLYG_FOLDER, env.BLYG_ORIGIN);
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
