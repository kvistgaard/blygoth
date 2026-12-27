# blygoth

Notes and threads on your own site, with copies on social media.

Blygoth is a client for [Blygger](https://blygger.org/), a decentralized publishing protocol. A site that uses it is called a *blyg*.

You write posts in the app or directly on GitHub, and blygoth publishes them as a static site and optionally sends copies to Bluesky, Mastodon and other networks. It also follows other people's blygs, and finds the posts that respond to yours.

There are two ways to write and publish:

- **On GitHub**, available now: a post is a Markdown file in your repository. You can write it in GitHub's editor, also in a phone's browser, or in Obsidian.
- **In the app**, in development: this will be the main way, on Android and desktop. Writing on GitHub will stay possible beside it.

Blygoth runs on GitHub, without a server, or on any computer with Node.js.

> [!NOTE]
> Blygoth is in development. [My blyg](https://velitchkov.eu/blyg/) is published with it, written on GitHub. Copies to other networks have been tested only on samples, not with real accounts.

## Setup

You do this once. You need a GitHub account and Git on your computer; on Windows, use Git Bash for the commands. Write your GitHub name wherever you see `you`.

Blygoth works with two repositories: a private one with **your posts** and settings, and **your website**, which [GitHub Pages](https://docs.github.com/en/pages/quickstart) shows as a site.

Four steps:

<details>
<summary>1. Prepare the website</summary>

Skip this step if you already have a site on GitHub Pages.

1. [Create a public repository](https://github.com/new) with the name `you.github.io`, and turn on **Add README**.
2. In that repository, open **Settings → Pages**. Under **Branch**, choose `main` and `/ (root)`, and save.

</details>

<details>
<summary>2. Create the repository for your posts</summary>

1. [Create a private repository](https://github.com/new) with the name `my-blyg`, and turn on **Add README**.
2. Copy the template into it:

   ```bash
   git clone https://github.com/kvistgaard/blygoth
   git clone https://github.com/you/my-blyg
   cp -r blygoth/setup/blygoth-data/. my-blyg
   ```

3. Open `my-blyg/settings.json` in a text editor and fill in:

   | Setting | Write |
   |---|---|
   | `origin` | the address of your blyg, such as `https://you.github.io/blyg/`. It can't be changed after your first post. |
   | `title`, `subtitle` | what stands at the top of the page |
   | `author` | your name; your homepage as `url`; and as `id` the IRI that identifies you, such as `https://example.com/#me` or your ORCID address. If you don't have one, use your homepage address with `#me` at the end |
   | `language`, `timezone` | such as `en` and `Europe/Paris` |

4. Save it on GitHub:

   ```bash
   cd my-blyg
   git add -A
   git commit -m "Set up my blyg"
   git push
   cd ..
   ```

</details>

<details>
<summary>3. Let blygoth write to the website</summary>

1. Make a key, which is two files:

   ```bash
   ssh-keygen -t ed25519 -N "" -f blyg-key
   ```

2. In the **website** repository, open **Settings → Deploy keys → Add deploy key**. Paste the content of `blyg-key.pub` and tick **Allow write access**.
3. In the repository with **your posts**, open **Settings → Secrets and variables → Actions**. On the **Secrets** tab, add `WEBSITE_KEY` with the whole content of `blyg-key`.
4. On the **Variables** tab, add two variables:

   | Variable | Value |
   |---|---|
   | `WEBSITE_REPOSITORY` | `you/you.github.io` |
   | `WEBSITE_FOLDER` | `blyg`, or `docs/blyg` if GitHub Pages shows the folder `docs` |

5. Delete both files: `rm blyg-key blyg-key.pub`
6. Test the key: in the repository with your posts, open **Actions → Test the website key → Run workflow**. A green tick means that it works.

</details>

<details>
<summary>4. Switch publishing on</summary>

On the same **Variables** tab, add `BLYG_PUBLISH` with the value `yes`. Your blyg goes online with your first published post.

</details>

## Write

A post is a Markdown file in the folder `posts`, with a few settings at the top:

```markdown
---
state: publish
networks: bluesky mastodon
---
> every present is burdened with the problems of redescribing its past and reprojecting its future.

— Luhmann
```

It goes online a few minutes after you save it on GitHub. Without `state: publish` it stays a draft. A post that starts with a title (`# Title`) is a thread, and you can add notes to it later.

- **On GitHub:** the page of the repository with your posts has buttons for a new note, a new thread and a note in a thread.
- **In Obsidian:** open that repository as a vault of its own. Make a note in `posts`, run the command **Templates: Insert template** and choose one. Each thread gets its own template, named after its title. Commit and push to publish.

If a post has a mistake in it, GitHub sends you an e-mail, and the page of the run under **Actions** says what to correct.

| To | Write |
|---|---|
| add a note to a thread | `thread:` and any part of the thread's title |
| send copies | `networks:` and any of `bluesky`, `mastodon`, `discord`, `substack`, `x`, `linkedin` |
| send only the title and the link | `copies: link`; for all posts, `"copies": "link"` in `settings.json` |
| change a post | your changes in its file, and `note:` with what changed |
| take a post down | `state: withdrawn`; deleting the file changes nothing online |
| show a picture | `![what it shows](../pictures/name.jpg)`, with the file in `pictures` |
| link to a post of yours | `[[name-of-its-file]]` |

<details>
<summary>More you can do in a post</summary>

| To | Write |
|---|---|
| quote a post in a thread | `![[name-of-its-file]]` on its own line; for a part of it, add the words on the next line after `>` |
| keep a post at the top | `keep at top: yes` |
| keep this version online for good | `pin: now`, or the number of an older version; a pin can't be taken back |
| answer a page or post, in a thread | `answers:` and its address |
| set the language | `language: bg` |
| give topics for the metadata | `topics:` and addresses of concepts |

</details>

Blygoth adds a line with an `id` to each published post. Leave it there, but delete it if you copy the file for a new post. Places and other private data are removed from pictures.

Everything below is optional.

## Social networks

To send copies, save the keys of your networks in the repository with your posts, under **Settings → Secrets and variables → Actions**.

<details>
<summary>Keys for each network</summary>

| Network | Secret | Variable | Where to get the key |
|---|---|---|---|
| Bluesky | `BLUESKY_APP_PASSWORD` | `BLUESKY_HANDLE`, such as `you.bsky.social` | **Settings → Privacy and security → App passwords** |
| Mastodon | `MASTODON_TOKEN` | `MASTODON_SERVER`, such as `https://mastodon.social` | **Preferences → Development → New application**, with the scopes `read`, `write:statuses` and `write:media` |
| Discord | `DISCORD_WEBHOOKS`, one line per channel: `server/channel: webhook address` | | **Server Settings → Integrations → Webhooks** |
| Substack Notes, X, LinkedIn | `BUFFER_API_KEY` | | [Buffer's API page](https://publish.buffer.com/settings/api), after you connect the networks there. The key expires after a year at most. |

</details>

On Discord, copies go to the first channel in your list. To choose others, write `discord: server/channel` in the post.

When you change a post, its copies on Mastodon and Discord change too. When you withdraw it, blygoth deletes the copies, except those sent through Buffer, which you delete by hand. On X, a copy has up to 280 characters.

## Reader and mentions

To follow a blyg or an RSS or Atom feed, open **Actions → Follow → Run workflow** in the repository with your posts and enter the address. Every few hours, blygoth saves the new posts in `data/timeline.json`. The app will show them; until then there is only the file.

Blygoth also looks for posts that respond to, quote, fork or link to yours, in the blygs you follow and in those listed on [blygger.com](https://blygger.com/). For each new one it opens an issue in the repository with your posts, and GitHub notifies you.

## Metadata

Each page describes its post in JSON-LD, with [schema.org](https://schema.org/) and Dublin Core. The file `posts.jsonld` holds the descriptions of all posts, for a knowledge graph to load. In the repository with your posts, `data/mentions.jsonld` says which posts elsewhere mention yours.

Links to your other works are recorded too, if you list their sites in `settings.json`: `"works": [{ "prefix": "https://example.com/essays/" }]`.

## On a computer

Blygoth also runs without GitHub, with Node.js 22 or later. There are no packages to install.

<details>
<summary>Commands</summary>

```bash
git clone https://github.com/kvistgaard/blygoth
cp -r blygoth/setup/blygoth-data my-blyg   # your posts and settings
cd my-blyg
export BLYG_FOLDER=../my-site              # where the site is written
node ../blygoth/bin/blygoth.js new         # starts a note
node ../blygoth/bin/blygoth.js publish     # writes the site
node ../blygoth/bin/blygoth.js             # lists all commands
```

Fill in `settings.json` as in step 2 of the setup before you publish.

</details>

## Roadmap

- App for Android and desktop
- Alerts on your phone
- Publishing on Nostr

## Licence

Apache License 2.0. See [LICENSE](LICENSE).

`src/vendor` holds [markdown-it](https://github.com/markdown-it/markdown-it), which has its own [licences](src/vendor/LICENSES.txt).
