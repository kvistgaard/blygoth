# blygoth

Notes and threads on your own site, with copies on social media.

{4R}

blygoth is a client for [Blygger](https://blygger.org/), a decentralized publishing protocol. A site that uses it is called a *blyg*.

You write posts in Markdown. blygoth publishes them as a static site and sends copies to Bluesky, Mastodon and other networks. It also follows other people's blygs and feeds, and finds the posts that respond to yours.

There are two ways to write and publish:

- **On GitHub**, available now: a post is a Markdown file in your repository. You can write it in GitHub's editor, also in a phone's browser.
- **In the app**, in development: this will be the main way, on Android and desktop. Writing on GitHub will stay possible beside it.

blygoth runs on GitHub, without a server, or on any computer with Node.js.

> [!NOTE]
> blygoth is in development. [Ivo's Blyg](https://velitchkov.eu/blyg/) is published with it, written on GitHub. Copies to other networks have been tested only on samples, not with real accounts.

## Installation

### On GitHub

1. Create a private repository for your posts.
2. Copy everything in [`setup/blygoth-data`](setup/blygoth-data) into it, including the hidden folder `.github`.
3. Follow the [setup steps](setup/blygoth-data/README.md#setup-once).

The site goes into a second repository, which GitHub Pages serves.

### On a computer

You need Node.js 22 or later. There are no packages to install.

```bash
git clone https://github.com/kvistgaard/blygoth
cp -r blygoth/setup/blygoth-data my-blyg   # your posts and settings
cd my-blyg
export BLYG_FOLDER=../my-site              # where the site is written
```

Write the address and title of your blyg and your name in `settings.json`. Then use the [commands](#commands) from the folder `my-blyg`.

## Posts

A post is one Markdown file in the folder `posts`. Write it in any editor, or on GitHub in a browser:

```markdown
---
state: publish
networks: bluesky mastodon
---
> every present is burdened with the problems of redescribing its past and reprojecting its future.

— Luhmann
```

The file can have any name that ends in `.md`. A post is a draft until its state is `publish`. Each time you change the text of a published post, it gets a new version.

| To | Write |
|---|---|
| send copies | `networks:` and any of `bluesky`, `mastodon`, `substack`, `x`, `linkedin` |
| start a thread | a title (`# …`) as the first line of the text |
| add a note to a thread | `thread:` and the name of the thread's file |
| say what changed | `note:` and a few words for readers |
| show a picture | `![what it shows](../pictures/name.jpg)`, with the picture in the folder `pictures` |
| link to another post | `[[name of its file]]` |
| take a post down | `state: withdrawn` |

Places and other private data are removed from pictures before they are published.

If a post has a mistake in it, the page of the run on GitHub says what to correct. The other posts are still published.

The [template's README](setup/blygoth-data/README.md#all-settings) lists all settings.

## Networks

| Network | Connection | New version of a post | Threads |
|---|---|---|---|
| Bluesky | direct | the copy stays as it was | each note replies to the one before |
| Mastodon | direct | the copy is edited | each note replies to the one before |
| Substack Notes, X, LinkedIn | through [Buffer](https://buffer.com/) | the copy stays as it was | each note is a separate post |

The [setup steps](setup/blygoth-data/README.md#setup-once) name the keys for each network.

When you withdraw a post, blygoth deletes its copies on Bluesky and Mastodon. It cannot remove a copy that Buffer has published, so `share` tells you which ones to delete by hand.

On X, a copy has up to 280 characters, the limit of a free account.

## Reader

You can follow blygs, their public lists, and RSS and Atom feeds. On GitHub, open **Actions → Follow → Run workflow** and enter the address.

The posts are saved in the folder `data`. The newest are listed in `data/timeline.json`.

> [!WARNING]
> The saved HTML is as its author sent it. Clean it before you show it anywhere.

## Mentions

blygoth looks for posts that respond to, quote, fork or link to yours. It looks in the blygs you follow and in those listed on [blygger.com](https://blygger.com/). `check` reports the new ones and saves them in `data/mentions.json`.

## Metadata

Each page describes its post in JSON-LD. The file `posts.jsonld` holds the descriptions of all posts, for a knowledge graph to load.

{/4R}

| About | The metadata gives |
|---|---|
| each post | `schema:name`, `schema:genre`, `schema:datePublished`, `schema:dateModified`, `schema:version`, `schema:author`, `schema:isPartOf` |
| its topics | `dcterms:subject` |
| other posts and works | `schema:sharedContent` for a quote, `schema:parentItem` for the post answered, `dcterms:references` for a link |
| its copies | `schema:workExample`, with the version each was made from |
| a withdrawn post | `schema:creativeWorkStatus`, and nothing of its text |

{4R}

## Commands

On GitHub, the workflows run `publish`, `share` and `check` for you. On a computer, run them from the folder with your posts:

```bash
node ../blygoth/bin/blygoth.js new                                # starts a note
node ../blygoth/bin/blygoth.js new --thread                       # starts a thread
node ../blygoth/bin/blygoth.js publish                            # writes the site
node ../blygoth/bin/blygoth.js share                              # sends copies of posts that are online
node ../blygoth/bin/blygoth.js follow https://blyg.blygger.org/   # follows a blyg or a feed
node ../blygoth/bin/blygoth.js check                              # fetches new posts and looks for mentions
```

Beside the pages, `publish` writes `feed.xml` and the Blygger files that other clients read.

Without a command, `blygoth.js` lists all commands and the environment variables for folders and accounts.

## Roadmap

- App for Android and desktop
- Alerts on your phone
- Tests with real accounts

{/4R}

## Licence

Apache License 2.0. See [LICENSE](LICENSE).

`src/vendor` holds [markdown-it](https://github.com/markdown-it/markdown-it), which has its own [licences](src/vendor/LICENSES.txt).
