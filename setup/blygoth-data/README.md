# blygoth-data

Your posts and private data for [blygoth](https://github.com/kvistgaard/blygoth).

## Write a post

A post is a Markdown file in the folder `posts`. You can write it in GitHub's editor,
on a computer or in a phone's browser. These links open a new file with the settings
already in it. They work in your own repository.
{4R}An app is in development. Writing on GitHub will stay possible beside it.{/4R}

- **[New note](../../new/main/posts?value=---%0Astate%3A%20draft%0Anetworks%3A%20%0A---%0AWrite%20here.%0A)**: a short text without a title.
- **[New thread](../../new/main/posts?value=---%0Astate%3A%20draft%0Anetworks%3A%20%0Akeep%20at%20top%3A%20no%0A---%0A%23%20Title%0A%0AWrite%20here.%0A)**: a text with a title. You can add notes to it later.
- **[Add a note to a thread](../../new/main/posts?value=---%0Astate%3A%20draft%0Athread%3A%20name-of-the-thread-file%0Anetworks%3A%20%0A---%0AWrite%20here.%0A)**: write the name of the thread's file after `thread:`.

Give the file any name that ends in `.md`, write, and press **Commit changes**. The
file looks like this:

```markdown
---
state: publish
networks: bluesky mastodon
---
> every present is burdened with the problems of redescribing its past and reprojecting its future.

— Luhmann
```

- **Nothing goes out while it says `draft`.** Change it to `publish` when the post is
  ready. About a minute later it is online.
- **Networks** can be bluesky, mastodon, substack, x and linkedin. Leave the line empty to
  publish only on your blyg.
- **Change a published post** by editing its file. Add `note: what changed` to tell readers
  why. To work on a longer change, set the state back to `draft`: what is online stays
  as it was.
- **Take a post down** with `state: withdrawn`. Deleting the file changes nothing online.
- **Pictures**: [upload the picture](../../upload/main/pictures) to the folder `pictures`, then
  write `![what it shows](../pictures/name.jpg)`. Places and other private data in it are
  removed before publishing.
- **Link to another post of yours** with `[[name-of-its-file]]` or
  `[[name-of-its-file | words to show]]`. In a thread, `![[name-of-its-file]]` on a line of
  its own quotes it.

Dates are filled in for you. So is a line with an `id` when a post is first published.
Leave that line as it is: it lets you rename the file. If you copy a file to start a
new post, delete the line in the copy.

If something is wrong, GitHub sends you an e-mail that the run failed. The
[page of the run](../../actions/workflows/publish.yml) says what to correct. It also lists what was
published and which drafts are waiting.

### All settings

```
state: draft                draft, publish or withdrawn
networks: bluesky mastodon  optional: any of bluesky, mastodon, substack, x, linkedin
thread: building-my-client  optional: the file of the thread this note belongs to
note: Corrected a date      optional: what changed in this version; readers see it
keep at top: yes            optional
pin: 1                      optional: versions to keep online for good
answers: https://…          optional, threads only: a page, one of your files, or the id of
                            a post in the reader
language: bg                optional
topics: https://…           optional: addresses of concepts, for the metadata
kind: thread                optional: note or thread. Without it, a text that begins with
                            a title (# …) is a thread
```

- What was published as a note stays a note, and the same goes for a thread.
- A pin cannot be taken back, and only the newest version can be pinned.
- Under a line that quotes a post, `> words` quotes only those words.

## What is in here

- `settings.json`: address, title, author and language of the blyg.
- `posts/`: one file per post, drafts included.
- `pictures/`: {4R}the pictures used in posts.{/4R}
- `data/`: what is followed, the posts fetched from there, notifications, and
  which copies were sent. Only the workflows write here.

`check.yml` runs about every 15 minutes. `publish.yml` runs when a post is saved.
Until publishing is switched on, it only says what would be published.

To follow a blyg or feed, open **Actions → Follow → Run workflow** and enter its
address. The page of the finished run lists everything followed, each with a key;
enter a key in the second field to stop following.

## Settings of the blyg

Set `link_to_blygoth` to `false` in `settings.json` to name blygoth in the footer without
a link.

## Metadata

Each post's page describes the post as JSON-LD, and `posts.jsonld` describes all of
them, for a knowledge graph to load. Three values in `settings.json` are for this:

- `author.id`: the address that stands for you, such as `https://example.com/#me`.
- `works`: sites with your other works. A link to one of them is recorded. `prefix`
  is how its addresses begin; `keep` names the parts after `?` that matter, if any.
- `labels`, optional: `withdrawn` and `untitled`, the names of a withdrawn post and
  of one without words. The defaults are “Withdrawn post” and “Post”.

## Setup, once

1. {4R}In `settings.json`, write the address and title of your blyg, and your name and
   homepage. The `id` under `author` is explained under [Metadata](#metadata).{/4R}
2. {4R}For phone alerts, once there is an app to receive them,{/4R} run `node bin/blygoth.js keys` in the code repository. Here,
   under **Settings → Secrets and variables → Actions**, save `PUSH_PRIVATE_KEY` as a
   secret, and `PUSH_PUBLIC_KEY` and `PUSH_CONTACT` as variables.
3. For publishing, this repository needs a key to the website repository:
   - Run `ssh-keygen -t ed25519 -f blyg-key` and press Enter twice for an empty
     passphrase. This makes `blyg-key.pub` (public) and `blyg-key` (private).
   - In the website repository, under **Settings → Deploy keys → Add deploy key**,
     paste the content of `blyg-key.pub` and tick **Allow write access**.
   - Here, under **Settings → Secrets and variables → Actions**, save the content of
     `blyg-key` as the secret `WEBSITE_KEY`.
   - On the **Variables** tab there, add `WEBSITE_REPOSITORY` (such as `you/website`)
     and `WEBSITE_FOLDER` (such as `docs/blyg`).
   - Delete both files from your computer.
4. For copies, save what you use: `BLUESKY_APP_PASSWORD`, `MASTODON_TOKEN` and
   `BUFFER_API_KEY` as secrets, `BLUESKY_HANDLE` and `MASTODON_SERVER`
   (`https://…`) as variables.
5. To go online, set the variable `BLYG_PUBLISH` to `yes`. Until then nothing is
   published and nothing is sent, but the page of each run already says what would be.
