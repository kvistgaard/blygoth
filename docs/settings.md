# Settings

**On this page**

- toc
{:toc}

## Settings of a post

The settings stand at the top of the file, between two lines with three hyphens. Each has a line of its own, and their order doesn't matter. You need only the ones you use, and a line with nothing after the colon counts as if it were not there.

```markdown
---
state: publish
networks: bluesky mastodon
copies: thread
---
The text of the post.
```

| Setting | What to write | More |
|---|---|---|
| `state` | `draft`, `publish` or `withdrawn`. Without this line, a post is a draft. | [Change](change.md) |
| `networks` | Any of `bluesky`, `mastodon`, `discord`, `nostr`, `substack`, `x`, `linkedin`, with spaces between them. Empty: the post stays on your blyg. | [Networks](networks.md) |
| `copies` | Can stay empty. Otherwise what goes to all networks of this post: `cut` for the beginning and a link, `thread` for all of it and a link, `link` for only the title and a link, `no link` for all of it without a link | [Copies](copies.md) |
| `bluesky`, `mastodon`, `nostr`, `substack`, `x`, `linkedin` | One of the same four words, for this network only | [Copies](copies.md#for-one-network-only) |
| `discord` | The names of Discord channels, if not the first one in your list | [Discord](networks.md#discord) |
| `thread` | The title of the thread that this note belongs to, or a part of it | [Threads](notes-and-threads.md#notes-and-threads) |
| `hoppers` | The names of the lists that this post is in, with commas between them | [Hoppers](notes-and-threads.md#hoppers) |
| `keep at top` | `yes` | [Threads](notes-and-threads.md#keep-a-post-at-the-top) |
| `note` | What changed in this version. Readers see it. | [Change](change.md) |
| `pin` | `now`, or the number of an older version. Can't be taken back. | [Pin](change.md#pin-a-version) |
| `answers` | The address of the page or post that this thread answers | [Answer](reading.md#answer-any-page) |
| `language` | Such as `bg`, if it is not the language of your blyg | |
| `topics` | Addresses of concepts, for the metadata | [Metadata](#metadata) |
| `kind` | `note` or `thread`. Rarely needed, because blygoth sees it from the text. | |

Two lines are written by blygoth:

- `id` is the permanent name of the post. Don't change it. If you copy a file to start a new post, delete this line from the copy.
- `aliases` holds the title or the first words, so that Obsidian finds the post. You can add names of your own.

Lines that begin with `x-` are ignored. They are for [other programs](#for-other-programs).

## Settings of your blyg

They are in the file `settings.json` in the repository with your posts.

### Change a setting

1. On GitHub, open the repository with your posts. In the list of files, click `settings.json`.
2. Click the pencil at the top right of the text.
3. Change a value, or add a new line anywhere after the first `{`. End the line with a comma.
4. Click **Commit changes**, and once more in the window that opens. *Commit* is GitHub's word for saving.

After a few minutes the change is on your blyg.

### All settings

This file has everything in it:

```json
{
  "origin": "https://you.github.io/blyg/",
  "title": "My blyg",
  "subtitle": "Notes and threads by [me](https://example.com/)",
  "author": {
    "name": "Your name",
    "url": "https://example.com/",
    "id": "https://example.com/#me"
  },
  "language": "en",
  "timezone": "Europe/Paris",
  "favicon": "favicon.svg",
  "works": [{ "prefix": "https://example.com/essays/" }],
  "copies": { "bluesky": "cut", "linkedin": "no link" },
  "x_limit": 280,
  "responses": true,
  "reading_page": "you/my-blyg",
  "writing_key": "MFkwEwYHKoZIzj0…",
  "webmention": "https://webmention.io/you.github.io/webmention",
  "link_to_blygoth": true
}
```

You need the first ones, up to `timezone`. The others are optional:

| Setting | What it does |
|---|---|
| `subtitle` | For several lines, write a list: `["Notes and threads by me", "Essays on another site"]` |
| `favicon` | The small picture that browsers show beside the title of your blyg in a tab: the name of an SVG or PNG file in the folder `pictures`. A PNG should be square, such as 192 by 192 pixels. |
| `works` | The sites with your other works, so that the [metadata](#metadata) knows that links to them are links to you |
| `copies` | What each network gets of a post, if the post doesn't say it: `cut`, `thread`, `link` or `no link`. See [Choose what is sent](copies.md#to-change-it-for-all-posts). |
| `x_limit` | How many characters your X account allows in one post, [280 or more](copies.md#x-with-a-paid-account) |
| `responses` | `true` shows [responses](reading.md#responses-to-you) from other blygs under your posts |
| `reading_page` | The repository with your posts. Switches the [reading page](reading.md) on. |
| `writing_key` | With this, blygoth checks that a post [from your phone](phone.md) comes from a device that you approved. Your reading page writes this line for you. With several devices, it can be a list. |
| `webmention` | Where other sites can [tell you about responses](reading.md#hear-of-responses-from-other-sites) |
| `link_to_blygoth` | `false` names blygoth at the foot of the page without a link |

Mind the commas: there is one after every line but the last. If one is missing, nothing is published, and the run under **Actions** ends with a red cross.

Don't change `origin` after your first post. The address is part of every post.

## Metadata

You can skip this part, unless you work with knowledge graphs. Everything here happens by itself.

- Each page describes its post in JSON-LD, with [schema.org](https://schema.org/) and Dublin Core.
- The file `posts.jsonld` on your blyg holds the descriptions of all posts, for a knowledge graph to load. See [the one of Ivo's Blyg](https://velitchkov.eu/blyg/posts.jsonld).
- In the repository with your posts, `data/mentions.jsonld` says which posts elsewhere mention yours. It is private.

### What you can add

**Who you are.** The `id` of the author in `settings.json` is the IRI that stands for you in all this data. Use the same one everywhere.

**Your other works.** List the sites where they are, and links to them are recorded as links to works of yours:

```json
"works": [{ "prefix": "https://example.com/essays/" }]
```

**What a post is about.** Give addresses of concepts in its settings:

```markdown
topics: https://example.com/concepts/gardening
```

## For other programs

Other programs can write posts too, because a post is only a text file in the folder `posts`.

- After each run, `data/published.json` says for every published file which version is online, and for any file what is wrong with it. A new draft is not in it.
- Lines at the top of a post that begin with `x-` are ignored, so a program can keep its own notes there.
