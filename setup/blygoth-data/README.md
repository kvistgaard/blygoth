# blygoth-data

Private data of [blygoth](https://github.com/kvistgaard/blygoth):

- `settings.json`: address, title, author and language of the blyg.
- `posts/`: one file per post, drafts included.
- `pictures/`: pictures used in posts, written as `![what it shows](pictures/name.jpg)`.
  Places and other private data in them are removed before publishing.
- `data/`: what is followed, the posts fetched from there, notifications, and
  which copies were sent. Only the workflows write here.

`check.yml` runs about every 15 minutes. `write.yml` runs when you write an issue or a
comment, and `publish.yml` when a file of a post is saved.

To follow a blyg or feed, open **Actions → Follow → Run workflow** and enter its
address. The page of the finished run lists everything followed, each with a key;
enter a key in the second field to stop following.

## Writing on GitHub

This works in the browser of a phone, without an app:

1. Open **Issues → New issue** and choose **Note** or **Thread**. Keep that page as a
   bookmark or on the home screen.
2. Write, choose the networks, and submit. About a minute later an answer appears
   under your text, with the address of the post or with what is wrong.

- **Add to a thread** with a comment under it. Each comment becomes a note in the thread.
  For a draft, make the first line of the comment just `draft`.
- **Change a post** by editing your text or comment. Under **What changed** you can
  tell readers why.
- **Take a post down** by changing **What to do** to `Withdraw`. In a comment, make the
  first line just `withdraw`. Deleting an issue or a comment changes nothing online.
- **Pictures** can be added as on GitHub. Write what a picture shows after `alt=` or
  between the square brackets.

Only what the owner of this repository writes is published. The rest of this page is
about the files behind it, which offer a few more settings. A later edit on GitHub
replaces the text in the file and keeps those settings.

## A post

The file name is the post's id. `node bin/blygoth.js new` in the code
repository makes a file with a new one.

```
---
kind: note                  note or thread
state: draft                draft, publish or withdrawn
note: Corrected a date      optional: what changed in this version; readers see it
networks: bluesky mastodon  any of bluesky, mastodon, substack, x, linkedin
thread: 0ab…                optional: the thread this note belongs to
keep at top: yes            optional
pin: 1                      optional: versions to keep online for good
answers: https://…          optional, threads only: a page, or the id of a post in the reader
language: bg                optional
topics: https://…           optional: addresses of concepts, for the metadata
---
The text, in Markdown.
```

- A published post with `state: draft` stays online as it is while you edit it.
- A pin cannot be taken back, and only the newest version can be pinned.
- To take a post down, use `withdrawn`. Deleting its file changes nothing online.
- In a thread, a line `![[id]]` quotes a post, and `> words` right under it
  quotes only those words. `[[id]]` or `[[id | text]]` links to a post.

Set `link_to_blygoth` to `false` in `settings.json` to name blygoth in the footer without
a link, for instance while its repository is private.

## Metadata

Each post's page describes the post as JSON-LD, and `posts.jsonld` describes all of
them, for a knowledge graph to load. Three values in `settings.json` are for this:

- `author.id`: the address that stands for you, such as `https://example.com/#me`.
- `works`: sites with your other works. A link to one of them is recorded. `prefix`
  is how its addresses begin; `keep` names the parts after `?` that matter, if any.
- `labels`, optional: `withdrawn` and `untitled`, the names of a withdrawn post and
  of one without words. The defaults are “Withdrawn post” and “Post”.

## Setup, once

1. While the code repository is private, open its **Settings → Actions → General**
   and, under **Access**, allow repositories owned by the same user.
2. For phone alerts, run `node bin/blygoth.js keys` in the code repository. Here,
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
   published and nothing is sent.
