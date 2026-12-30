# Choose what is sent

Two lines at the top of a post decide how it is cross-posted. `networks` says to which networks its copies go, and `copies` says how much of the post they contain:

```markdown
networks: bluesky linkedin
copies:
```

**You can leave `copies` empty, as here.** Then blygoth chooses what suits each network. You need the rest of this page only if you want something else.

If you leave `networks` empty too, the post stays only on your blyg. You can add a network later, and the copy is sent then.

## If you leave `copies` empty

| Network | What it gets |
|---|---|
| Bluesky, Mastodon, Discord, Nostr, Substack Notes | A short note whole. Of a long one the beginning, as much as fits. Always with a link to your blyg. |
| LinkedIn, X | The whole text, without a link, because these two show posts with links to fewer people. On X, a long text becomes several posts. |

This is a note on a blyg, and its copy on Bluesky:

<div class="beside">
<figure class="example">
<figcaption>On <a href="https://velitchkov.eu/blyg/t/7yc069409g1kb3hd19sc12npan/">Ivo's Blyg</a></figcaption>
<p>In Erewhon, the satirical effect relies on an anthropocentric view. If that is bracketed, the justice system looks like a debugging system for an evolutionary algorithm.</p>
<p class="provenance">28 Dec 2026, 10:44 CET · Also on <a href="https://bsky.app/profile/did:plc:ij6qgzlhgjg2fie4lgt4inmz/post/3n5pu6no42crg">Bluesky</a> · <a class="permalink" href="https://velitchkov.eu/blyg/f/396eqw97mtpg4f7gzy960xk61f/">Permalink</a></p>
</figure>
<figure class="example">
<figcaption>On Bluesky</figcaption>
<blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:ij6qgzlhgjg2fie4lgt4inmz/app.bsky.feed.post/3n5pu6no42crg" data-bluesky-embed-color-mode="system"><p>In Erewhon, the satirical effect relies on an anthropocentric view. If that is bracketed, the justice system looks like a debugging system for an evolutionary algorithm.</p><p><a href="https://bsky.app/profile/did:plc:ij6qgzlhgjg2fie4lgt4inmz/post/3n5pu6no42crg">Open the copy on Bluesky</a></p></blockquote>
</figure>
</div>
<script async src="https://embed.bsky.app/static/embed.js" charset="utf-8"></script>

Under the note, *Also on* leads readers to the copies. It names only those that everybody can open, so it never names Discord. A copy that went through Buffer is sometimes named a few hours later than the others.

## To send something else

Write one of these four words after `copies:`, and it counts for all networks of this post:

| Word | Text in the copy | Link to your blyg |
|---|---|---|
| `cut` | The beginning, as much as fits | Yes |
| `thread` | All of it, in several posts if it is long | Yes, in the first post |
| `link` | Only the title, or the first words if there is no title | Yes |
| `no link` | All of it, in several posts if it is long | No |

For example, this sends a long note to Bluesky and Mastodon as a thread, with nothing left out:

```markdown
networks: bluesky mastodon
copies: thread
```

### Which word to choose

- **`cut`** when the beginning makes people curious enough to click.
- **`thread`** when you want people to read everything without leaving the network.
- **`link`** when the text makes no sense in pieces.
- **`no link`** when the network shows posts with links to fewer people.

### How they look

Here is one text in the first three ways, as it would arrive on Bluesky. It has 411 characters, so it doesn't fit into one post. The link is the card below the text.

<figure class="example">
<figcaption><code>cut</code> sends one post, which breaks off with three dots</figcaption>
<div class="copy">
<p>Blygger is an open protocol for publishing short notes and longer threads on your own site. Every post keeps a permanent identity while its text can change in numbered versions with a public change history. Any version can be pinned so it can be cited, and posts can be quoted inside others, forked…</p>
<p class="card">Link to the post on your blyg</p>
</div>
</figure>

<figure class="example">
<figcaption><code>thread</code> sends two posts, and nothing is left out</figcaption>
<div class="copy">
<p>Blygger is an open protocol for publishing short notes and longer threads on your own site. Every post keeps a permanent identity while its text can change in numbered versions with a public change history.</p>
<p class="card">Link to the post on your blyg</p>
</div>
<div class="copy">
<p>Any version can be pinned so it can be cited, and posts can be quoted inside others, forked and answered across sites with their source recorded, all without a platform or servers that talk to each other.</p>
</div>
</figure>

<figure class="example">
<figcaption><code>link</code> sends one post with the first words, because this text has no title</figcaption>
<div class="copy">
<p>Blygger is an open protocol for publishing short notes and longer threads on your own site. Every…</p>
<p class="card">Link to the post on your blyg</p>
</div>
</figure>

With `no link`, the copy is the same as with `thread`, but without the card.

### For one network only

Add another line to the settings of the post, with the name of the network, a colon and one of the four words. Don't write it after `copies:`.

```markdown
networks: bluesky mastodon
linkedin: cut
```

This post goes to three networks, because the line `linkedin` also chooses LinkedIn. Bluesky and Mastodon get what they always get.

Discord has no line of its own for this, because `discord:` names [the channels](networks.md#discord).

## To change it for all posts

If you find yourself writing the same word in every post, put it in the file `settings.json` instead ([how to change it](settings.md#change-a-setting)). Name only the networks that you want to change, and the others keep what the first table says:

```json
"copies": {
  "bluesky": "thread",
  "x": "link"
},
```

If the file already has `copies` with a line for each network, change the words there. For the same everywhere, one word is enough: `"copies": "cut",`.

What a post says counts more than `settings.json`, and in a post a line for one network counts more than `copies`.

## Good to know

- With `link`, even a short note is sent only as its title or first words, and without its pictures.
- Of a [thread](notes-and-threads.md) on your blyg, `cut` sends only the first paragraph after the title, even if more would fit. To send all of it, write `thread`.
- `thread` and `no link` make several posts on Bluesky, Mastodon and X. The other networks get one post.
- Blygoth divides a long text between paragraphs or sentences where it can. The pictures are in the first post.
- A quote is sent in quotation marks, and on Discord as a quote. See [How a quote is cross-posted](links-and-quotes.md#how-a-quote-is-cross-posted).
- A text written by AI is not sent. A link to the post stands in its place, also with `no link`. See [How a post with AI text is cross-posted](links-and-quotes.md#how-a-post-with-ai-text-is-cross-posted).
- With `no link`, words that you linked stay in the copy without their link. An address that you wrote out stays.
- With `no link`, the copy gets the link after all if something is missing from it: if the text doesn't fit, for example on LinkedIn after 3,000 characters, or if the post quotes another post.

Which of this has been used with real accounts is in [What has been tried](networks.md#what-has-been-tried).

## Threads that grow

The title of a thread stays on your blyg. Its copy starts with the opening text, like any other thread there.

Each note that you add can have copies too. Give it its own `networks:` line. On Bluesky and Mastodon the copy continues the thread, as an answer to the copy before it. On the other networks it is a post of its own.

## How long a copy can be

| Network | Characters in one post |
|---|---|
| Bluesky | 300 |
| X | 280, or [more with a paid account](#x-with-a-paid-account) |
| Mastodon | 500 on most servers. Some allow more, and blygoth asks yours. |
| Discord | 2,000 |
| LinkedIn | 3,000 |
| Nostr | 5,000 |
| Substack Notes | 10,000 |

The link counts too, except on Bluesky, where it is usually a card below the text.

### X with a paid account

X allows longer posts to those who pay for it. Write in `settings.json` how many characters you want to use, from 280 to 25,000:

```json
"x_limit": 25000
```

Without this line it is 280. If you stop paying, change it back, or X will refuse your longer posts.

## When you change or withdraw a post

| Network | You change the post | You withdraw it |
|---|---|---|
| Mastodon, Discord | The copy changes too | The copy is deleted |
| Bluesky | The copy stays as it was | The copy is deleted |
| Nostr | The copy stays as it was | Blygoth asks for its deletion, which some apps ignore |
| Substack Notes, X, LinkedIn | The copy stays as it was | You delete it by hand; the log of the run under **Actions** has the link |

If you take a network out of the `networks:` line after the copy was sent, the copy stays there.
