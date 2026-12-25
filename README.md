# Blyg client: reader, notifications and cross-posting

The parts of the Blygger client that run in the background. They need no server
and no Cloudflare: a timed job, such as GitHub Actions, or any computer with
Node 22 can run them. There are no packages to install.

| Part | Folder | What it does |
| --- | --- | --- |
| Reader | `src/reader` | Follows blygs, their public lists, and RSS or Atom feeds, and keeps local copies |
| Notifications | `src/mentions` | Finds posts that respond to, quote, fork or link to yours, and checks each at its source |
| Cross-posting | `src/crosspost` | Copies posts to Bluesky and Mastodon, edits or removes them, and never posts twice |

Not here yet: the publisher, the app, Substack Notes, phone alerts and metadata
for the knowledge graph.

## Use

```sh
node bin/blyg.js follow https://blyg.blygger.org/
node bin/blyg.js check
```

Run `node bin/blyg.js` for all commands and settings. Everything is stored as
JSON files in `data/`; `data/timeline.json` lists the newest posts, and
`data/mentions.json` holds the notifications.

Cross-posting has no command yet, because it needs the publisher's output. The
entry point is `crosspost()` in `src/crosspost/engine.js`.

## Good to know

- **Stored HTML is as its author sent it.** Clean it before showing it.
- **Notifications are private.** Nothing publishes them.
- **A mention from a listed blyg** counts from the first check on. Older ones
  are found only in blygs you follow.
- **Bluesky copies are not edited** when you publish a new version. Mastodon
  copies are.

## Tests

```sh
npm test
```

Set `BLYGGER_SPEC` to a copy of the
[specification repository](https://github.com/blygger/blygger-spec) to also run
against the sample blygs published there.
