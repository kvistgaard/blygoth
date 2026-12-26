# blygoth-data

Private data of [blygoth](https://github.com/kvistgaard/blygoth):

- `settings.json`: address, title, author and language of the blyg.
- `posts/`: one file per post, drafts included.
- `pictures/`: pictures used in posts, written as `![what it shows](pictures/name.jpg)`.
  Places and other private data in them are removed before publishing.
- `data/`: what is followed, the posts fetched from there, notifications, and
  which copies were sent. Only the workflows write here.

`check.yml` runs about every 15 minutes. `publish.yml` runs when a post is saved.

To follow a blyg or feed, open **Actions → Follow → Run workflow** and enter its
address. The page of the finished run lists everything followed, each with a key;
enter a key in the second field to stop following.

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
---
The text, in Markdown.
```

- A published post with `state: draft` stays online as it is while you edit it.
- A pin cannot be taken back, and only the newest version can be pinned.
- To take a post down, use `withdrawn`. Deleting its file changes nothing online.
- In a thread, a line `![[id]]` quotes a post, and `> words` right under it
  quotes only those words. `[[id]]` or `[[id | text]]` links to a post.

## Setup, once

1. While the code repository is private, open its **Settings → Actions → General**
   and, under **Access**, allow repositories owned by the same user.
2. For phone alerts, run `node bin/blygoth.js keys` in the code repository. Here,
   under **Settings → Secrets and variables → Actions**, save `PUSH_PRIVATE_KEY` as a
   secret, and `PUSH_PUBLIC_KEY` and `PUSH_CONTACT` as variables.
3. For publishing, make a key with `ssh-keygen -t ed25519 -f blyg-key -N ""`. Add
   `blyg-key.pub` to the website repository under **Settings → Deploy keys**, with
   write access. Save the content of `blyg-key` here as the secret `WEBSITE_KEY`,
   then delete both files. Add the variables `WEBSITE_REPOSITORY`
   (such as `you/website`) and `WEBSITE_FOLDER` (such as `docs/blyg`).
4. For copies, save what you use: `BLUESKY_APP_PASSWORD`, `MASTODON_TOKEN` and
   `BUFFER_API_KEY` as secrets, `BLUESKY_HANDLE` and `MASTODON_SERVER`
   (`https://…`) as variables.
5. To go online, set the variable `BLYG_PUBLISH` to `yes`. Until then nothing is
   published and nothing is sent.
