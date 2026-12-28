# Links and quotes

## Link to a page

Write the words that people click in square brackets, and the address in round ones:

```markdown
[Link & Think](https://www.linkandth.ink/)
```

## Link to a post of yours

Write the name of its file in double square brackets, without `.md`. To choose the words of the link, add them after a vertical line:

```markdown
[[building-blygoth]]
[[building-blygoth|Building blygoth]]
```

Without words of your own, the link shows the first words of the post.

Readers can tell the two kinds of links apart. A link to one of your own posts has a dashed underline. Point at it, and you see what it leads to:

<figure class="example">
<figcaption>From <a href="https://velitchkov.eu/blyg/f/3h2t76cap0gtg937zg5z921svq/">a note</a> on Ivo's Blyg</figcaption>
<p>Now blygoth distinguishes between internal and external references. Internal references look like this: <a data-preview="Building blygoth" data-about="Thread" data-when="26 Dec 2026, 16:20 CET" href="https://velitchkov.eu/blyg/t/3qpdqm2hqd17tb15y444tqrnr2/">Building blygoth</a>. And external references look like this: <a href="https://www.linkandth.ink/">Link &amp; Think</a>.</p>
</figure>

## Quote a post

In a thread you can show another post. Put an exclamation mark in front of the brackets, on a line of its own:

```markdown
![[internal-and-external-references]]
```

To show only a part, repeat the exact words on the next line, after a `>`:

```markdown
![[building-blygoth]]
> A post keeps its address when I edit it.
```

Only a thread can quote. A note can link to a post, as above.

## Quote a post from another blyg

First, [follow the blyg](reading.md) or save the post on your reading page, so that blygoth has it. Then there are two ways:

- On your reading page, click the arrow beside the post. It starts a response with the quote already in it.
- Or write the `id` of the post in the brackets. It is the long word of 26 letters and digits in the address of the post.

  ```markdown
  ![[55e4jy3qpwqjknsq4gn5wyx1bn]]
  ```

Under the quote, readers see *Quoting* and the name of its author, with links to the post and to that blyg. The other blyg is told about it.

<!-- BEFORE THE RELEASE: put a figure here with a real quote from another blyg on Ivo's Blyg, as a <figure class="example">. -->

## Quote a book or a page

This is ordinary Markdown: put a `>` in front of each line.

```markdown
The states approach to model events is great

> IES defines an event as the spatiotemporal extent of all its participants
```

Readers see the quote in grey, with a line beside it:

<figure class="example">
<figcaption>From <a href="https://velitchkov.eu/blyg/f/72j2pxm5e01p855gq5n0e8sdp5/">a note</a> on Ivo's Blyg</figcaption>
<p>The <a href="https://royalsocietypublishing.org/rsos/article/13/11/252415/484265/IES-the-UK-Government-Information-Exchange?__readwiseLocation=">IES</a> looks good. Back in time, I was already impressed by the thinking behind the IDEAS ontology. The states approach to model events is great</p>
<blockquote>
<p>IES defines an event as the spatiotemporal extent of all its participants—more accurately, the sum of all the participating states. This allows us to model events where participations start and end at different times, and where participants come and go, again just using the same simple combinations of states and relationships.</p>
</blockquote>
</figure>
