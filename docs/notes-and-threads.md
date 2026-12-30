# Notes, threads, hoppers

**On this page**

- toc
{:toc}

## Notes and threads

There are two kinds of posts.

- A **note** is a single short text. The protocol advises at most 2,000 characters. Blygoth publishes longer ones too, and tells you.
- A **thread** has a title and can grow. You add notes to it whenever you have more to say.

A post that starts with a title is a thread:

```markdown
# Building blygoth
```

A note or a thread stays what it is after it is published.

### How a thread grows

A note belongs to a thread if it has the line `thread:`, with the title of the thread or a part of it. Each new note appears at the end of the thread, and also has a page of its own.

Here is a note at the end of a thread. The first date says when it was written, and the second that it was changed later. *Permalink* leads to its own page, which links back to the thread:

<figure class="example">
<figcaption>From <a href="https://velitchkov.eu/blyg/t/3qpdqm2hqd17tb15y444tqrnr2/">Building blygoth</a> on Ivo's Blyg</figcaption>
<p>The bigger risk is someone getting into my GitHub account or the keys stored there, and Cloudflare wouldn't prevent that.</p>
<blockquote class="blyg-transclusion" style="margin-top:1.8rem;padding-top:1.8rem">
<p>Added Discord for cross-posting.</p>
<p class="provenance">27 Dec 2026, 11:42 CET · changed 27 Dec 2026, 12:35 CET · <a class="permalink" href="https://velitchkov.eu/blyg/f/48k0v87k48hxd4g2ayxadvz0cg/">Permalink</a></p>
</blockquote>
</figure>

On the front page, a thread shows how it opens and its newest note. The rest is one click away.

To collect notes from different threads, use a [hopper](#hoppers).

### Start with only a title

You can publish a thread that has nothing but a title, and write everything as notes. [Erewhon notes](https://velitchkov.eu/blyg/t/7yc069409g1kb3hd19sc12npan/) on Ivo's Blyg began that way.

### Keep a post at the top

New posts push older ones down the front page. To keep one at the top, add this to its settings:

```markdown
keep at top: yes
```

This is different from [pinning](change.md#pin-a-version), which keeps a version of a post online for good.

## Hoppers

A hopper is a list of your posts on one subject. A thread has a beginning, and its notes follow one another. A hopper only collects: it can hold notes from different threads, single notes and whole threads, and one post can be in several hoppers.

[Never Push On a String](https://venkateshrao.com/blyg/h/never-push-on-a-string/) on Venkatesh Rao's blyg shows what a hopper can be: ideas for a book, collected one at a time.

### Put a post in a hopper

Write the name of the hopper in the settings of the post:

```markdown
hoppers: Gardening
```

A name can have spaces and capital letters, such as *Slow reading*. For several hoppers, put a comma between the names: `hoppers: Gardening, Slow reading`. You can do this with a new post or with one that is already online. The post gets no new version, because its text stays the same.

In Obsidian, click beside `hoppers`. You see the names you have used before, and you can choose one or type a new one.

![The line hoppers in Obsidian, with a list of two names to choose from: Gardening and Slow reading](assets/pictures/obsidian-hoppers.png)

### Start a hopper

Use a new name in a post, and publish the post. Blygoth then makes a file for the hopper in the folder `hoppers` of the repository with your posts, such as `hoppers/Gardening.md`.

A new hopper is private. Nothing on your blyg mentions it, so you can collect posts in it for as long as you like. If you misspelled a name, correct it in the post. The file with the wrong name goes away by itself, unless you wrote something in it.

### Make it public

Open the file of the hopper in the folder `hoppers`, in Obsidian or on GitHub, where you click the pencil to edit it. Change `private` to `public`. Below the settings you can say what the hopper is about:

```markdown
---
state: public
---
What grows in my garden, and what doesn't.
```

A few minutes after you send it to GitHub, readers see:

- **A page for the hopper**, with all of its posts. Its address is made from the name, in small letters and with hyphens: *Slow reading* is at `/h/slow-reading/` on your blyg. It [stays the same](#rename-a-hopper) from then on. The one that you added last comes first, and a note from a thread has a link to its thread.
- **A feed for the hopper**, so that people can follow only this subject.
- **A link beside each post** in it, such as *In the hopper Gardening*.
- **A line with your hoppers on the front page**, once at least three of them are public.

To take the page and the feed offline, change `public` back to `private`. The posts stay online.

### Rename a hopper

As long as a hopper is private, change its name as you like: write the new name in your posts.

When a hopper goes public, its address is made from the name it has at that moment, and stays the same from then on. To rename it after that:

1. Bring your folder up to date first, if you work on a computer. Blygoth has added a line `address` to the file of the hopper, such as `address: slow-reading`. Don't change or remove this line.
2. Rename the file of the hopper in the folder `hoppers`. The new name of the file becomes the title. In your posts you can keep the old name or write the new one; both lead to the same hopper.

The page, the feed and the order of the posts stay as they are, so nobody loses a link.

Don't change the name only in your posts. That starts a new, private hopper. If no post is left in the old one, its page and feed go offline.

If you want to show a title that a file name can't hold, such as one with a question mark, add a line `title` to the file:

```markdown
---
state: public
title: What grows here?
address: gardening
---
```
