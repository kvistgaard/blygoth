# blygoth

A [Blygger](https://blygger.org/) client for blygs on static sites. These are the
parts that run in the background. They need no server and no Cloudflare: a timed
job, such as GitHub Actions, or any computer with Node 22 can run them. There are
no packages to install.

| Part | Folder | What it does |
| --- | --- | --- |
| Reader | `src/reader` | Follows blygs, their public lists, and RSS or Atom feeds, and keeps local copies |
| Notifications | `src/mentions` | Finds posts that respond to, quote, fork or link to yours, and checks each at its source |
| Phone alerts | `src/alerts` | Sends new notifications to your own devices by web push, encrypted, without a service to sign up for |
| Look | `src/site` | The stylesheet and theme switch; open `sample.html` to see them |
| Cross-posting | `src/crosspost` | Copies posts to Bluesky, Mastodon, Substack Notes, X and LinkedIn, edits or removes copies where the network allows it, and never posts twice |

Not here yet: the publisher, the app (which will also register devices for
alerts) and metadata for the knowledge graph.

## Use

```sh
node bin/blygoth.js follow https://blyg.blygger.org/
node bin/blygoth.js check
```

Run `node bin/blygoth.js` for all commands and settings. Everything is stored as
JSON files in `data/`; `data/timeline.json` lists the newest posts, and
`data/mentions.json` holds the notifications.

Cross-posting has no command yet, because it needs the publisher's output. The
entry point is `crosspost()` in `src/crosspost/engine.js`.

## Run it every 15 minutes

`action.yml` makes the check a GitHub Actions step, and `setup/blygoth-data` holds a
ready workflow and the setup steps for the private data repository.

## Good to know

- **Stored HTML is as its author sent it.** Clean it before showing it.
- **Notifications are private.** Nothing publishes them.
- **A mention from a listed blyg** counts from the first check on. Older ones
  are found only in blygs you follow.
- **Bluesky copies are not edited** when you publish a new version. Mastodon
  copies are.
- **A thread can grow.** Each new note in it is posted on Bluesky and Mastodon as
  a reply to the copy of the note before. Pass `follows: chainOf(thread, id)` with
  the note. Buffer cannot reply to a published post, so on Substack Notes, X and
  LinkedIn every note is a separate post.
- **Substack Notes, X and LinkedIn go through Buffer,** which needs a Buffer API
  key and a connected channel for each. The client treats published copies there
  as fixed, so `crosspost()` reports what is left to do by hand as `byHand`.
- **X gets up to 280 characters,** the limit of a free X account.
- **The address of a copy made through Buffer can arrive later,** once Buffer has
  published it. Later runs fill it in.
- **The Buffer connection follows its published reference** and has not been
  tried with a real account.
- **Phone alerts** are tested against the example in the standard, not yet with a
  real phone.

## Tests

```sh
npm test
```

Set `BLYGGER_SPEC` to a copy of the
[specification repository](https://github.com/blygger/blygger-spec) to also run
against the sample blygs published there.
