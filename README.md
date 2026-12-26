# blygoth

A [Blygger](https://blygger.org/) client that publishes your notes and threads with
GitHub Pages and cross-posts them to Bluesky, Mastodon and other social media. It
needs no server and no Cloudflare: posts are files in a private repository, and
GitHub Actions, or any computer with Node 22, turns them into a static site. There
are no packages to install.

In development: tested on samples, not yet with real accounts.

| Part | Folder | What it does |
| --- | --- | --- |
| Publisher | `src/publish` | Turns posts written in Markdown into web pages, a feed and Blygger files, with versions, quotes, pinned versions, withdrawal and growing threads; describes every post as JSON-LD for a knowledge graph |
| Reader | `src/reader` | Follows blygs, their public lists, and RSS or Atom feeds, and keeps local copies |
| Notifications | `src/mentions` | Finds posts that respond to, quote, fork or link to yours, and checks each at its source; tells other blygs when you mention them |
| Phone alerts | `src/alerts` | Sends new notifications to your own devices by web push, encrypted, without a service to sign up for |
| Look | `src/site` | The stylesheet and theme switch; open `sample.html` to see them |
| Cross-posting | `src/crosspost` | Copies posts to Bluesky, Mastodon, Substack Notes, X and LinkedIn, edits or removes copies where the network allows it, and never posts twice |

Not here yet: the app, which will also register devices for alerts.

## Use

```sh
node bin/blygoth.js follow https://blyg.blygger.org/
node bin/blygoth.js check
```

Run `node bin/blygoth.js` for all commands and settings. Everything is stored as
JSON files in `data/`; `data/timeline.json` lists the newest posts, and
`data/mentions.json` holds the notifications.

`new` starts a post, `publish` writes the site and `share` sends the copies and
mentions of posts that are online.

## Run it on GitHub

[`setup/blygoth-data`](setup/blygoth-data) is a template for the private repository
with your posts. Its README explains the setup and how to write a post. Your
address, name and accounts are settings there, never in this repository. The two
actions, `action.yml` (regular check) and `publish/action.yml`, are run by the
workflows in it.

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

- **Metadata is checked before anything is written.** `posts.jsonld` must hold every
  post it held before, and say the same as the pages. If not, nothing is published.
- **Pages also work from a folder on a computer,** without a network.

## Tests

```sh
npm test
```

Set `BLYGGER_SPEC` to a copy of the
[specification repository](https://github.com/blygger/blygger-spec) to also run
against the sample blygs published there.

`src/vendor` holds [markdown-it](https://github.com/markdown-it/markdown-it) with
its licences.
