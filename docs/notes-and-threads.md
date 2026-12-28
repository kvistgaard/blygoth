# Notes and threads

There are two kinds of posts.

- A **note** is a single short text. The protocol advises at most 2,000 characters. Blygoth publishes longer ones too, and tells you.
- A **thread** has a title and can grow. You add notes to it whenever you have more to say.

A post that starts with a title is a thread:

```markdown
# Building blygoth
```

A note or a thread stays what it is after it is published.

## How a thread grows

A note belongs to a thread if it has the line `thread:`, with the title of the thread or a part of it. Each new note appears at the end of the thread, and also has a page of its own.

Here is a note at the end of a thread. The first date says when it was written, and the second that it was changed later. *Permalink* leads to its own page:

<figure class="example">
<figcaption>From <a href="https://velitchkov.eu/blyg/t/3qpdqm2hqd17tb15y444tqrnr2/">Building blygoth</a> on Ivo's Blyg</figcaption>
<p>The bigger risk is someone getting into my GitHub account or the keys stored there, and Cloudflare wouldn't prevent that.</p>
<blockquote class="blyg-transclusion" style="margin-top:1.8rem;padding-top:1.8rem">
<p>Added Discord for cross-posting.</p>
<p class="provenance">27 Dec 2026, 11:42 CET · changed 27 Dec 2026, 12:35 CET · <a class="permalink" href="https://velitchkov.eu/blyg/f/48k0v87k48hxd4g2ayxadvz0cg/">Permalink</a></p>
</blockquote>
</figure>

On the front page, a thread shows how it opens and its newest note. The rest is one click away.

To collect notes from different threads, use a [hopper](hoppers.md).

## Start with only a title

You can publish a thread that has nothing but a title, and write everything as notes. [Erewhon notes](https://velitchkov.eu/blyg/t/7yc069409g1kb3hd19sc12npan/) on Ivo's Blyg began that way.

## Keep a post at the top

New posts push older ones down the front page. To keep one at the top, add this to its settings:

```markdown
keep at top: yes
```

This is different from [pinning](change.md#pin-a-version), which keeps a version of a post online for good.
