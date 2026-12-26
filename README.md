# blygoth

Notes and threads on your own site, with copies on social media.

blygoth is a client for [Blygger](https://blygger.org/), an open format for personal microblogs. A blog in this format is a *blyg*. blygoth turns posts written in Markdown into a static site, copies them to Bluesky, Mastodon and other networks, follows other people's blygs and feeds, and tells you when someone responds to yours.

It runs on GitHub Actions and GitHub Pages, or on any computer with Node.js. It needs no server.

blygoth is in development. It is tested on samples, not yet with real accounts on the networks, and there is no app yet. Posts are written as Markdown files.

## Installation

blygoth needs Node.js 22 or later. There are no packages to install:

```bash
git clone https://github.com/kvistgaard/blygoth
cd blygoth
npm test
```

To run it on GitHub, copy [`setup/blygoth-data`](setup/blygoth-data) into a private repository of your own. [Its README](setup/blygoth-data/README.md) lists the setup steps.

## Usage

```bash
node bin/blygoth.js new                                # starts a note
node bin/blygoth.js new --thread                       # starts a thread
node bin/blygoth.js publish                            # writes the site
node bin/blygoth.js share                              # sends the copies of posts that are online
node bin/blygoth.js follow https://blyg.blygger.org/   # follows a blyg or a feed
node bin/blygoth.js check                              # fetches new posts and looks for mentions
```

`node bin/blygoth.js` alone lists every command, and the environment variables for folders and accounts. On GitHub, the workflows run `publish`, `share` and `check` for you.

### Posts

A post is one Markdown file in your private repository. Write it in any editor, or in GitHub's, also in a phone's browser:

```markdown
---
state: publish
networks: bluesky mastodon
---
Autonomy is not independence.
```

The file can have any name. A post is a draft until its state is `publish`. When you save a published post, blygoth puts it online, and when you save it again, it makes a new version.

| To | Write |
|---|---|
| start a thread | a title (`# …`) as the first line of the text |
| add a note to a thread | `thread:` and the name of the thread's file |
| say what changed | `note:` and a few words for readers |
| show a picture | `![what it shows](../pictures/name.jpg)`, with the picture in the folder `pictures` |
| link to another post | `[[name of its file]]` |
| take a post down | `state: withdrawn` |

If something is wrong with a post, the others are published all the same, and the page of the run on GitHub says what to correct. The [setup README](setup/blygoth-data/README.md) has links that open a new post, and a list of all settings.

### What `publish` writes

| File | Contents |
|---|---|
| `index.html`, `page/<n>/` | the stream of posts |
| `f/<id>/`, `t/<id>/` | the page of each note and each thread |
| `feed.xml` | the RSS feed |
| `posts.jsonld` | a description of every post, for a knowledge graph |
| `blyg.json`, `items/` | the Blygger files, which other clients read |
| `media/` | the pictures, without places and other private data |

Pages also work from a folder on a computer, without a network.

## Networks

| Network | Connection | New version of a post | Threads |
|---|---|---|---|
| Bluesky | direct | the copy stays as it was | each note replies to the one before |
| Mastodon | direct | the copy is edited | each note replies to the one before |
| Substack Notes, X, LinkedIn | through [Buffer](https://buffer.com/) | the copy stays as it was | each note is a separate post |

A copy is never sent twice. The page of a post links to its copies.

When you withdraw a post, its copies on Bluesky and Mastodon are deleted. Through Buffer, a published copy can't be edited or removed, so `share` tells you what is left to do by hand. A post on X gets up to 280 characters, the limit of a free account.

## Reader

`check` keeps local copies of the posts from every blyg, public list, and RSS or Atom feed you follow. They are stored in `data/`, which `BLYG_DATA` can change, and `data/timeline.json` lists the newest. The stored HTML is as its author sent it, so clean it before you show it anywhere.

## Notifications

blygoth looks for posts that respond to, quote, fork or link to yours. It checks each one at its source before it tells you, and never publishes them. With your own keys, it sends alerts to your phone by web push.

## Metadata

Each page describes its post as JSON-LD, and `posts.jsonld` repeats all the descriptions in one file.

| About | The metadata gives |
|---|---|
| each post | `schema:name`, `schema:genre`, `schema:datePublished`, `schema:dateModified`, `schema:version`, `schema:author`, `schema:isPartOf` |
| its topics | `dcterms:subject` |
| other posts and works | `schema:sharedContent` for a quote, `schema:parentItem` for the post answered, `dcterms:references` for a link |
| its copies | `schema:workExample`, with the version each was made from |
| a withdrawn post | `schema:creativeWorkStatus`, and nothing of its text |

If the metadata has a fault, or a published post is missing from it, nothing is published.

## Roadmap

- App for Android and desktop
- Tests with real accounts

## Licence

Apache License 2.0. See [LICENSE](LICENSE).

`src/vendor` holds [markdown-it](https://github.com/markdown-it/markdown-it), which has its own [licences](src/vendor/LICENSES.txt).
