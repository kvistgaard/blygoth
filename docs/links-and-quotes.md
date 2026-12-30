# Links, quotes, pictures, AI

**On this page**

- toc
{:toc}

## Links and quotes

### Link to a page

Write the words that people click in square brackets, and the address in round ones:

```markdown
[Link & Think](https://www.linkandth.ink/)
```

### Link to a post of yours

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

### Quote a post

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

### Quote a post from another blyg

First, [follow the blyg](reading.md) or save the post on your reading page, so that blygoth has it. Then there are two ways:

- On your reading page, click the arrow beside the post. It starts a response with the quote already in it.
- Or write the `id` of the post in the brackets. It is the long word of 26 letters and digits in the address of the post.

  ```markdown
  ![[55e4jy3qpwqjknsq4gn5wyx1bn]]
  ```

Under the quote, readers see *Quoting* and the name of its author, with links to the post and to that blyg. The other blyg is told about it.

<!-- BEFORE THE RELEASE: put a figure here with a real quote from another blyg on Ivo's Blyg, as a <figure class="example">. -->

### Quote a book or a page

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

To name the source, add a last line that begins with a dash:

```markdown
> IES defines an event as the spatiotemporal extent of all its participants
>
> – The author's name
```

### How a quote is cross-posted

Bluesky, Mastodon, Substack Notes, X, LinkedIn and Nostr show only plain text. So blygoth puts the quote in quotation marks there, in a paragraph of its own. The source stands below it:

<figure class="example">
<figcaption>The quote above, as it would arrive on Bluesky</figcaption>
<div class="copy">
<p>The states approach to model events is great</p>
<p>“IES defines an event as the spatiotemporal extent of all its participants”<br>
– The author's name</p>
</div>
</figure>

If you have put quotation marks around the whole quote yourself, blygoth adds none. The marks count as characters of the post.

Discord can show quotes, so there it has a line beside it and no quotation marks.

This is only for quotes with `>`. A post that you quote with `![[ ]]` is not part of the copy.

## Pictures

In Obsidian, you can [drag a picture into the text](obsidian.md#add-a-picture). Everywhere else:

1. Put the file into the folder `pictures`.
2. In your post, write what it shows and the name of the file:

   ```markdown
   ![A path through the woods](../pictures/woods.jpg)
   ```

The words in the square brackets are for people who can't see the picture. They also go to the social networks. If you leave them out, the post is published, and the run under **Actions** reminds you.

### What you should know

- Blygoth takes JPEG, PNG, GIF and WebP files. Photos from some phones are HEIC files, so save those as JPEG first.
- In this way of writing, capital letters count: `Woods.JPG` and `woods.jpg` are two different names.
- Photos often remember where they were taken. Blygoth removes this and other private data from the picture before it publishes it. The file in your private repository stays as it is.
- If you add a picture on GitHub, use **Upload a picture**, and don't paste it into the editor.
- A drawing or a diagram can [fit both the light and the dark theme](#drawings-in-light-and-dark).
- Pictures go along to the networks, as many as each network allows. On Bluesky it is at most four, each up to 1 MB.

### Drawings in light and dark

Readers see your blyg in light or in dark, as their device is set or as they choose with the small icon at the top right. A drawing on white paper would be a bright box on a dark page. Blygoth prevents that: you make one drawing, in dark ink on white, and it fits both.

This is the same file, shown twice:

<div class="beside">
<figure class="example theme-light">
<figcaption>In the light theme</figcaption>
<img src="assets/pictures/cross-posting-ink.png" alt="The diagram of how copies are sent, in dark ink on the cream colour of the page">
</figure>
<figure class="example theme-dark">
<figcaption>In the dark theme</figcaption>
<img src="assets/pictures/cross-posting-ink.png" alt="The same diagram, in light ink on the dark page">
</figure>
</div>

In the light theme, the white paper takes the cream colour of the page. In the dark theme, the ink is light, and the paper is as dark as the page. In neither is there a box around the drawing.

Social networks get your file as it is, dark on white, and there it stays a white box in the dark. This is one of the benefits of having a blyg: on your own pages you decide how your work is shown.

#### How to make such a drawing

Blygoth does this with a PNG file that has only shades of grey, at most 16 of them, and no transparent parts. Few drawing programs save such a file by themselves, but one command makes it from any picture:

1. Draw with any program, in dark lines on a white or transparent background. Colours become grey, so don't let the meaning depend on them.
2. Save the drawing as a PNG file, such as `drawing.png`.
3. Install [ImageMagick](https://imagemagick.org/download/), a free program that changes pictures. You do this once. On Windows, open the program Terminal and enter `winget install ImageMagick.Q16-HDRI`. On a Mac with [Homebrew](https://brew.sh/), enter `brew install imagemagick`.
4. Open a terminal in the folder with the drawing. On Windows, click with the right mouse button in the folder and choose **Open in Terminal**. On a Mac, click the folder with the right mouse button and choose **Services → New Terminal at Folder**.
5. Enter this line, with the name of your file in place of `drawing.png`, and a new name at the end:

   ```bash
   magick drawing.png -background white -flatten -colorspace gray -depth 4 grey.png
   ```

6. Use the new file, `grey.png`, in your post like any other picture.

If the computer answers that it doesn't know `magick`, close the terminal and open it again. Some versions of Linux have an older ImageMagick, where the first word is `convert`.

To see whether it worked, open the post on your blyg and change the theme with the icon at the top right. If the drawing stays a white box, the post still has the old file.

Don't do this with photos. They would lose their colours, and in the dark theme they would look like a negative.

#### How it works

You don't need to know this to use it.

- **Blygoth recognises the drawing.** When it publishes a PNG file, it looks at how the file is stored: greyscale, with 4 bits or fewer for each point, which gives 16 shades at most. Photos are practically never stored like that. It ends the address of such a picture with `-ink.png`.
- **The style sheet does the rest.** It finds pictures with that ending and leaves all others alone:

  - In the light theme, `mix-blend-mode: multiply` lets the colour of the page show through the white paper.
  - In the dark theme, `filter: invert(1)` makes black and white change places, and `brightness(.92)` dims the light ink a little, so that it doesn't glare. Then `mix-blend-mode: screen` lets the paper, now black, disappear into the dark page.

Your file is not changed. This is also why it works only on pages with the style sheet of blygoth.

## Let AI fill a gap

You write your posts. But sometimes a paragraph is missing that an AI could write from your own posts, such as a summary of the last three. You can leave a gap for it. Blygoth itself needs no AI and doesn't use one.

### Mark the gap

Put two marks on lines of their own, and between them say what you want. Name the posts to draw on:

```markdown
[TK]
One paragraph that sums up [[first post]] and [[second post]]
[/TK]
```

In Obsidian, insert the template **Gap for AI**. You can use it in two ways:

- **In a new, empty note.** It makes a complete draft, with the settings at the top and the gap below them.
- **In a post that you have begun.** Click where the gap belongs before you insert it. What you have filled in at the top stays, such as the networks. Only `state` becomes `draft`, also in a post that is already online. The version that is online stays there until you write `publish` again.

A post with an empty gap is not published, so you can't forget it.

### Have it filled

Ask an AI that can edit your repository, such as Claude Code, to fill the gap. The file `CLAUDE.md` in your repository tells it the rules:

- It uses only the posts that you named.
- It changes nothing outside the marks.
- It sets the post to `draft`.

If you use Claude Code on your own computer, open it in the folder of your posts and write, for example, *Fill the gap in my newest post*. It changes only the file, so you don't need to send anything to GitHub first. Obsidian shows the text at once.

Read the text and change what you like. Then publish the post yourself.

### What readers see

The marks and your request are never published. A thin dashed line shows where the text of the AI starts, and another where it ends. Beside the text, readers see that it was written with AI, and from which posts and web pages. On a phone, and near the top of a post, the words stand below it, as here:

<figure class="example">
<figcaption>A sample, because no post on Ivo's Blyg has such a passage</figcaption>
<p>My own words before it.</p>
<div class="blyg-tk-gen">
<p>A guide helps most when it goes one step at a time, and links that look different show where they lead.</p>
</div>
<p class="ai-label">Written with AI from <a data-preview="A note about gentle guides" data-about="Note" href="#what-readers-see">A note about gentle guides</a> and <a data-preview="Internal and external references" data-about="Note" href="#what-readers-see">Internal and external references</a>, as stated by the author</p>
<p>My own words after it.</p>
</figure>

The label is for text. A gap can also be filled with only a picture, such as a diagram. Then there is no label.

If you change one of the posts it draws on, blygoth tells you that the passage may be out of date. It changes nothing by itself.

### How a post with AI text is cross-posted

Social networks have no place for such a label. So the text of the AI stays on your blyg. The networks get your own words, and a link to the post where the text of the AI would be:

<figure class="example">
<figcaption>The sample above, as it would arrive on Bluesky</figcaption>
<div class="copy">
<p>My own words before it.</p>
<p><a href="#how-a-post-with-ai-text-is-cross-posted">you.github.io</a></p>
<p>My own words after it.</p>
</div>
</figure>

The link is there on every network, also if you chose `no link`. There is no second one at the end.

If the whole post was written by AI, only the link goes out, and the title if it has one. A gap filled with only a picture is cross-posted like the rest of the post, with the picture.
