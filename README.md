# blygoth

Notes and threads on your own site, with copies on social media.

Blygoth is a client for [Blygger](https://blygger.org/), a decentralized publishing protocol. A site that uses it is called a *blyg*.

You write posts in the app or directly on GitHub, and blygoth publishes them as a static site and optionally sends copies to Bluesky, Mastodon and other networks. It also follows other people's blygs, and finds the posts that respond to yours.

There are two ways to write and publish:

- **On GitHub**, available now: a post is a Markdown file in your repository. You can write it in GitHub's editor, also in a phone's browser.
- **In the app**, in development: this will be the main way, on Android and desktop. Writing on GitHub will stay possible beside it.

Blygoth runs on GitHub, without a server, or on any computer with Node.js.

> [!NOTE]
> Blygoth is in development. [My blyg](https://velitchkov.eu/blyg/) is published with it, written on GitHub. Copies to other networks have been tested only on samples, not with real accounts.

## Setup

You need a GitHub account and Git on your computer. The commands below work in a terminal on Mac and Linux, and in Git Bash on Windows. Write your GitHub name wherever you see `you`.

Blygoth works with two repositories:

- **your posts**: a private repository with your posts, drafts and settings
- **your website**: a repository that [GitHub Pages](https://docs.github.com/en/pages/quickstart) shows as a site; blygoth writes the pages there

### 1. Prepare the website

Skip this step if you already have a site on GitHub Pages.

1. [Create a public repository](https://github.com/new) with the name `you.github.io`, and turn on **Add README**.
2. In that repository, open **Settings → Pages**. Under **Branch**, choose `main` and `/ (root)`, and save.

### 2. Create the repository for your posts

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

### 3. Let blygoth write to the website

1. Make a key. This writes two files, `blyg-key` and `blyg-key.pub`:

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

5. Delete both files from your computer: `rm blyg-key blyg-key.pub`
6. Test the key: in the repository with your posts, open **Actions → Test the website key → Run workflow**. A green tick means that it works.

### 4. Switch publishing on

On the same **Variables** tab, add `BLYG_PUBLISH` with the value `yes`. Until then, blygoth only says what it would publish.

### 5. Write your first post

Open the repository with your posts. Its page shows [how to write and publish](setup/blygoth-data/README.md). Your blyg goes online with your first published post.

Everything below is optional.

## Social networks

Blygoth can send a copy of a post to the networks you choose. Save the keys of those you use in the repository with your posts, under **Settings → Secrets and variables → Actions**:

| Network | Secret | Variable | Where to get the key |
|---|---|---|---|
| Bluesky | `BLUESKY_APP_PASSWORD` | `BLUESKY_HANDLE`, such as `you.bsky.social` | In Bluesky: **Settings → Privacy and security → App passwords** |
| Mastodon | `MASTODON_TOKEN` | `MASTODON_SERVER`, such as `https://mastodon.social` | On your server: **Preferences → Development → New application**, with the scopes `read`, `write:statuses` and `write:media` |
| Substack Notes, X, LinkedIn | `BUFFER_API_KEY` | | Connect the networks in [Buffer](https://buffer.com/), then create a key on its [API page](https://publish.buffer.com/settings/api). The key expires after a year at most. |

Then name the networks in each post that should have copies. The copies behave differently:

| Network | When you change the post | When you withdraw the post | Threads |
|---|---|---|---|
| Bluesky | the copy stays as it was | the copy is deleted | each note replies to the one before |
| Mastodon | the copy is edited | the copy is deleted | each note replies to the one before |
| Substack Notes, X, LinkedIn | the copy stays as it was | you delete the copy by hand | each note is a separate post |

On X, a copy has up to 280 characters, the limit of a free account.

## Reader

You can follow blygs, their public lists, and RSS and Atom feeds. In the repository with your posts, open **Actions → Follow → Run workflow** and enter the address. The page of the finished run lists everything you follow, each with a key. To stop following something, enter its key in the second field.

Blygoth looks for new posts about every 15 minutes and saves them in the folder `data`. The newest are listed in `data/timeline.json`. The app will show them; until then there is only the file.

## Mentions

Blygoth looks for posts that respond to, quote, fork or link to yours. It looks in the blygs you follow and in those listed on [blygger.com](https://blygger.com/). For each new one it opens an issue in the repository with your posts, with links to both posts, and GitHub notifies you. Close the issue once you have seen it.

The full list is in `data/mentions.json`. For a knowledge graph there is also `data/mentions.jsonld`, which says which post elsewhere mentions which post of yours, and how. A mention that is taken back disappears from it.

## Metadata

Each page describes its post in JSON-LD. The file `posts.jsonld` holds the descriptions of all posts, for a knowledge graph to load.

| About | The metadata gives |
|---|---|
| each post | `schema:name`, `schema:genre`, `schema:datePublished`, `schema:dateModified`, `schema:version`, `schema:author`, `schema:isPartOf` |
| its topics | `dcterms:subject` |
| other posts and works | `schema:sharedContent` for a quote, `schema:parentItem` for the post answered, `dcterms:references` for a link |
| its copies | `schema:workExample`, with the version each was made from |
| a withdrawn post | `schema:creativeWorkStatus`, and nothing of its text |

## More settings

These can be added to `settings.json`:

| Setting | What it does |
|---|---|
| `works` | Sites with your other works, as a list such as `[{ "prefix": "https://example.com/essays/" }]`. Links to them are recorded in the metadata. |
| `labels` | The names in the metadata of a withdrawn post and of one without words, such as `{ "withdrawn": "Withdrawn post", "untitled": "Post" }`. |
| `link_to_blygoth` | `false` names blygoth in the footer without a link. |

## On a computer

Blygoth also runs without GitHub. You need Node.js 22 or later. There are no packages to install.

```bash
git clone https://github.com/kvistgaard/blygoth
cp -r blygoth/setup/blygoth-data my-blyg   # your posts and settings
cd my-blyg
export BLYG_FOLDER=../my-site              # where the site is written
```

Fill in `settings.json` as in [step 2](#2-create-the-repository-for-your-posts). Then use the commands from the folder `my-blyg`:

```bash
node ../blygoth/bin/blygoth.js new                                # starts a note
node ../blygoth/bin/blygoth.js new --thread                       # starts a thread
node ../blygoth/bin/blygoth.js publish                            # writes the site
node ../blygoth/bin/blygoth.js share                              # sends copies of posts that are online
node ../blygoth/bin/blygoth.js follow https://blyg.blygger.org/   # follows a blyg or a feed
node ../blygoth/bin/blygoth.js check                              # fetches new posts and looks for mentions
```

Without a command, `blygoth.js` lists all commands and the environment variables for folders and accounts.

## Roadmap

- App for Android and desktop
- Cross-post to Discord
- Alerts on your phone
- Publishing on Nostr

## Licence

Apache License 2.0. See [LICENSE](LICENSE).

`src/vendor` holds [markdown-it](https://github.com/markdown-it/markdown-it), which has its own [licences](src/vendor/LICENSES.txt).
