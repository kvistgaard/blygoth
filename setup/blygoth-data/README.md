# Write and publish on GitHub

Your posts for [blygoth](https://github.com/kvistgaard/blygoth). To set it up or to connect social networks, see [Setup](https://github.com/kvistgaard/blygoth#setup).

An app is in development. Writing on GitHub will remain as a second option beside it.

## Write

1. Open a new file. These links work on GitHub, in your own repository:
   - **[New note](../../new/main/posts?value=---%0Astate%3A%20draft%0Anetworks%3A%20%0A---%0AWrite%20here.%0A)**: a short text without a title
   - **[New thread](../../new/main/posts?value=---%0Astate%3A%20draft%0Anetworks%3A%20%0Akeep%20at%20top%3A%20no%0A---%0A%23%20Title%0A%0AWrite%20here.%0A)**: a text with a title, to which you can add notes later
   - **[Add a note to a thread](../../new/main/posts?value=---%0Astate%3A%20draft%0Athread%3A%20name-of-the-thread-file%0Anetworks%3A%20%0A---%0AWrite%20here.%0A)**: after `thread:`, write the name of the thread's file
2. Give the file any name that ends in `.md`, such as `my-first-post.md`.
3. Write your text in Markdown, below the second `---`.
4. Press **Commit changes**. The post is saved as a draft.

## Write in Obsidian

You can also open this repository as a vault in Obsidian. Once, turn on **Settings → Core plugins → Templates**, and choose `templates` as the template folder.

1. Make a new note in the folder `posts` and give it a name.
2. Run the command **Templates: Insert template** and choose a note, a thread, or a note in a thread.
3. Write, and change `draft` to `publish` when the post is ready. It goes online once you commit and push it.

Files in `templates` are never published.

## Publish

1. Open the file in the folder [`posts`](posts) and press the pencil.
2. Change `state: draft` to `state: publish`.
3. If you want copies, write the networks after `networks:`. Choose from `bluesky`, `mastodon`, `substack`, `x` and `linkedin`.
4. Press **Commit changes**. The post is online a few minutes later.

The file then looks like this:

```markdown
---
state: publish
networks: bluesky mastodon
---
> every present is burdened with the problems of redescribing its past and reprojecting its future.

— Luhmann
```

If a post has a mistake in it, GitHub sends you an e-mail that the run failed. The [page of the run](../../actions/workflows/publish.yml) says what to correct. It also lists what was published and which drafts are waiting.

Blygoth adds a line with an `id` to each published post. Leave it as it is. If you copy a file to start a new post, delete that line in the copy.

## Change or take down

- **Change a published post** by editing its file. Add `note: what changed` to tell readers why.
- **Work on a longer change** by setting the state back to `draft`. What is online stays as it was until you publish again.
- **Take a post down** with `state: withdrawn`. Deleting the file changes nothing online.

## Pictures and links

- **Show a picture**: [upload it](../../upload/main/pictures) to the folder `pictures`, then write `![what it shows](../pictures/name.jpg)`. Places and other private data in it are removed before publishing.
- **Link to another post of yours**: `[[name-of-its-file]]` or `[[name-of-its-file | words to show]]`.
- **Quote a post in a thread**: `![[name-of-its-file]]` on a line of its own. To quote only some words, write them on the next line after `>`.

## All settings

These go between the two lines with `---`. All are optional.

| Setting | What it does |
|---|---|
| `state: publish` | `draft`, `publish` or `withdrawn`; without it, a post is a draft |
| `networks: bluesky mastodon` | sends copies to these networks |
| `thread: name-of-the-file` | adds this note to that thread |
| `note: Corrected a date` | tells readers what changed in this version |
| `keep at top: yes` | keeps the post at the top of your blyg |
| `pin: 1` | keeps version 1 online for good; only the newest version can be pinned, and a pin can't be taken back |
| `answers: https://…` | says what a thread answers: a page or one of your files |
| `language: bg` | the language of the post, if it is not the usual one |
| `topics: https://…` | addresses of concepts, for the metadata |
| `kind: thread` | makes a text without a title a thread; a published note can't become a thread, nor a thread a note |
