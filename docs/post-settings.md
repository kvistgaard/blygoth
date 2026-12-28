# Settings of a post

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
| `thread` | The title of the thread that this note belongs to, or a part of it | [Threads](notes-and-threads.md) |
| `hoppers` | The names of the lists that this post is in, with commas between them | [Hoppers](hoppers.md) |
| `keep at top` | `yes` | [Threads](notes-and-threads.md#keep-a-post-at-the-top) |
| `note` | What changed in this version. Readers see it. | [Change](change.md) |
| `pin` | `now`, or the number of an older version. Can't be taken back. | [Pin](change.md#pin-a-version) |
| `answers` | The address of the page or post that this thread answers | [Answer](reading.md#answer-any-page) |
| `language` | Such as `bg`, if it is not the language of your blyg | |
| `topics` | Addresses of concepts, for the metadata | [Metadata](metadata.md) |
| `kind` | `note` or `thread`. Rarely needed, because blygoth sees it from the text. | |

Two lines are written by blygoth:

- `id` is the permanent name of the post. Don't change it. If you copy a file to start a new post, delete this line from the copy.
- `aliases` holds the title or the first words, so that Obsidian finds the post. You can add names of your own.

Lines that begin with `x-` are ignored. They are for [other programs](computer.md#for-other-programs).
