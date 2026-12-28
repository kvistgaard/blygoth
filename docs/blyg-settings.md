# Settings of your blyg

They are in the file `settings.json` in the repository with your posts.

## Change a setting

1. On GitHub, open the repository with your posts. In the list of files, click `settings.json`.
2. Click the pencil at the top right of the text.
3. Change a value, or add a new line anywhere after the first `{`. End the line with a comma.
4. Click **Commit changes**, and once more in the window that opens. *Commit* is GitHub's word for saving.

After a few minutes the change is on your blyg.

## All settings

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
  "works": [{ "prefix": "https://example.com/essays/" }],
  "copies": { "bluesky": "cut", "linkedin": "no link" },
  "x_limit": 280,
  "responses": true,
  "reading_page": "you/my-blyg",
  "webmention": "https://webmention.io/you.github.io/webmention",
  "link_to_blygoth": true
}
```

You need the first ones, up to `timezone`. The others are optional:

| Setting | What it does |
|---|---|
| `subtitle` | For several lines, write a list: `["Notes and threads by me", "Essays on another site"]` |
| `works` | The sites with your other works, so that the [metadata](metadata.md) knows that links to them are links to you |
| `copies` | What each network gets of a post, if the post doesn't say it: `cut`, `thread`, `link` or `no link`. See [Choose what is sent](copies.md#to-change-it-for-all-posts). |
| `x_limit` | How many characters your X account allows in one post, [280 or more](copies.md#x-with-a-paid-account) |
| `responses` | `true` shows [responses](responses.md) from other blygs under your posts |
| `reading_page` | The repository with your posts. Switches the [reading page](reading.md) on. |
| `webmention` | Where other sites can [tell you about responses](responses.md#hear-of-responses-from-other-sites) |
| `link_to_blygoth` | `false` names blygoth at the foot of the page without a link |

Mind the commas: there is one after every line but the last. If one is missing, nothing is published, and the run under **Actions** ends with a red cross.

Don't change `origin` after your first post. The address is part of every post.
