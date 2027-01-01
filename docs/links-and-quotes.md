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

You read a post on somebody's blyg and want to quote it in yours.

1. [Follow the blyg](reading.md#follow-a-site), if you don't follow it yet. Blygoth can quote only what it has collected.
2. On your reading page, find the post and click the arrow under it. A new draft opens on GitHub, with the quote already in it. If you [prepared writing on the page](phone.md#prepare-it), it opens there.
3. Write your text, change `draft` to `publish` and click **Commit changes**.

To put the quote into a thread that you have begun, write the `id` of the post in the brackets instead. It is the long word of 26 letters and digits in the address of the post.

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

## Code

Put three backticks on a line of their own before the code and after it. Name the language right after the first three:

````markdown
```sparql
SELECT ?cat WHERE { ?cat a ex:Cat }
```
````

Readers see the code in colours, in the light and the dark theme. Blygoth uses the same rules for the languages as GitHub, and the same names: `sparql`, `turtle`, `json`, `yaml`, `python`, `javascript` and many more. Without a name, or with one that blygoth doesn't know, the code is shown without colours.

The social networks get the code as plain text.

## Pictures

### Drag a picture into a post

This works in Obsidian, best with [the plugin of blygoth switched on](obsidian.md#let-blygoth-help-while-you-write):

1. Drag the picture from any folder of your computer into the text of your post. You can also copy a picture and paste it there. Obsidian puts the file into the folder `pictures`.
2. A small window asks what the picture shows. Write a few words, and press **Enter**.

![A small window in Obsidian, with the picture, the question What does the picture show?, and the answer A path through the woods](assets/pictures/obsidian-describe.png)

These words are for people who can't see the picture. They also go to the social networks. If you press **Escape** instead, the picture stays without them. The post is published all the same, and the run under **Actions** reminds you.

**Without the plugin**, you can drag and paste pictures too. Obsidian then writes a line like the first one here. It is right as it is. To say what the picture shows, add an upright line, `|`, and your words before the closing brackets, as in the second:

```markdown
![[woods.jpg]]
![[woods.jpg|A path through the woods]]
```

If you set up your blyg before 29 December 2026, first [tell Obsidian where pictures go](obsidian.md#add-a-picture).

### Choose a picture that you have

With the plugin switched on, type `![` in your post. A list of the pictures in the folder `pictures` opens, the newest first. Type a part of the name to make the list shorter, choose a picture with the arrow keys, and press **Enter**. The same small window asks what it shows.

![The beginning of a line in Obsidian, and below it a list of three pictures, each with a small preview: woods.jpg, garden.jpg and cross-posting.png](assets/pictures/obsidian-pictures.png)

### Write the line yourself

You need this on GitHub, where pictures [are uploaded first](github.md#add-a-picture), and in other programs. It works in Obsidian too.

1. Put the file into the folder `pictures`.
2. In your post, write what it shows in square brackets, and the name of the file in round ones:

   ```markdown
   ![A path through the woods](../pictures/woods.jpg)
   ```

Here capital letters count: `Woods.JPG` and `woods.jpg` are two different names.

### What you should know

- Blygoth takes JPEG, PNG, GIF and WebP files. Photos from some phones are HEIC files, so save those as JPEG first.
- Photos often remember where they were taken. Blygoth removes this and other private data from the picture before it publishes it. The file in your private repository stays as it is.
- If you add a picture on GitHub, use **Upload a picture**, and don't paste it into the editor.
- A drawing or a diagram can [fit both the light and the dark theme](#drawings-in-light-and-dark).
- Pictures go along to the networks, as many as each network allows. On Bluesky it is at most four, each up to 1 MB.

### Drawings in light and dark

Readers see your blyg in light or in dark, as their device is set or as they choose with the word after “Theme” at the bottom right. A drawing on white paper would be a bright box on a dark page. Blygoth prevents that: you make one drawing, in dark ink on white, and it fits both.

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

Draw with any program, in black and greys on a white or transparent background, and save the drawing as a PNG file. Blygoth does the rest. A drawing with colours, or one saved as JPEG, stays as it is, on its white paper.

If your drawing has colours, one command makes them grey. Don't let the meaning depend on them.

1. Save the drawing as a PNG file, such as `drawing.png`.
2. Install [ImageMagick](https://imagemagick.org/download/), a free program that changes pictures. You do this once. On Windows, open the program Terminal and enter `winget install ImageMagick.Q16-HDRI`. On a Mac with [Homebrew](https://brew.sh/), enter `brew install imagemagick`.
3. Open a terminal in the folder with the drawing. On Windows, click with the right mouse button in the folder and choose **Open in Terminal**. On a Mac, click the folder with the right mouse button and choose **Services → New Terminal at Folder**.
4. Enter this line, with the name of your file in place of `drawing.png`, and a new name at the end:

   ```bash
   magick drawing.png -background white -flatten -colorspace gray -depth 4 grey.png
   ```

5. Use the new file, `grey.png`, in your post like any other picture.

If the computer answers that it doesn't know `magick`, close the terminal and open it again. Some versions of Linux have an older ImageMagick, where the first word is `convert`.

To see whether it worked, open the post on your blyg and change the theme with the word after “Theme” at the bottom right. If the drawing stays a white box, the post still has the old file.

Don't do this with photos. They would lose their colours, and in the dark theme they would look like a negative.

#### How it works

You don't need to know this to use it.

- **Blygoth recognises the drawing.** When it publishes a PNG file, it looks at the picture itself: only black, white and greys, with at least half of it white paper. How your program saved the file makes no difference. It ends the address of such a picture with `-ink.png`.
- **The style sheet does the rest.** It finds pictures with that ending and leaves all others alone:

  - In the light theme, `mix-blend-mode: multiply` lets the colour of the page show through the white paper.
  - In the dark theme, `filter: invert(1)` makes black and white change places, and `brightness(.92)` dims the light ink a little, so that it doesn't glare. Then `mix-blend-mode: screen` lets the paper, now black, disappear into the dark page.

Your file is not changed. This is also why it works only on pages with the style sheet of blygoth.

## Let AI fill a gap

You write your posts. But sometimes a paragraph is missing that an AI could write, such as a summary of your last three posts. You can leave a gap for it, and fill it with a click in Obsidian. Blygoth itself needs no AI and doesn't use one.

### Prepare it once

The button in Obsidian uses Claude Code, a program of the company Anthropic, on your own computer. So it doesn't work on a phone. You need a paid Claude account: Pro is enough, a free one is not.

1. Open a terminal. On Windows, press the Windows key and **X**, and choose **Terminal** or **Windows PowerShell**. On a Mac, open the program Terminal.
2. Enter this line. It takes a while and shows nothing in the meantime.

   On Windows:

   ```powershell
   irm https://claude.ai/install.ps1 | iex
   ```

   On a Mac or on Linux:

   ```bash
   curl -fsSL https://claude.ai/install.sh | bash
   ```

3. Close the terminal and open it again. Enter `claude`, and follow the steps to sign in. When you are signed in, you can close the terminal. If something doesn't work, see [Claude's guide for new users](https://code.claude.com/docs/en/terminal-guide).
4. In Obsidian, [switch the plugin of blygoth on](obsidian.md#let-blygoth-help-while-you-write).

### Mark the gap

In Obsidian, [insert the template](obsidian.md#write-a-note) **Note with a gap for AI**:

- **For a new note**, insert it into an empty note. If the note belongs to a thread, write a part of the thread's title beside `thread`. Otherwise leave that empty.
- **In a post that you have begun**, click where the gap belongs, and insert it there. What you have filled in at the top stays. Only `state` becomes `draft`, also in a post that is already online. The version that is online stays there until you write `publish` again.

The gap is what stands between the two marks, `[TK]` and `[/TK]`. Write there what you want. If the AI should draw on posts of yours, name them in double square brackets:

```markdown
[TK]
One paragraph that sums up [[first post]] and [[second post]]
[/TK]
```

If you name no posts, take the empty brackets `[[]]` of the template out. If you don't say how long the text should be, you get one short paragraph.

A post with an empty gap is not published, so you can't forget it.

### Have it filled

![A gap in Obsidian. Between the marks stands: One paragraph that sums up building-blygoth and erewhon-notes. Beside the second mark is the button Fill with AI.](assets/pictures/obsidian-gap.png)

1. Click **Fill with AI**, beside the second mark. The button shows what Claude is doing, and for how long. It stops after ten minutes at most.
2. Read the text that appears in the gap, and change what you like. If the request needed facts that your posts don't have, Claude has looked them up on the web, and each has a link to its page. Follow the links to check them.
3. If you don't like the text, change your request and click **Write again**. The new text replaces the old one.
4. Change `state` to `publish`, and [send it to GitHub](obsidian.md#publish).

The marks and your request stay in your file.

When you click the button, and only then, these go to Claude: this post, the posts that you named, and up to ten of your published posts as examples of how you write. Claude can search the web and read pages there. It can't read or change the files on your computer.

If you put a text by an AI into the gap yourself, write a line with only `[=]` above it, below your request. It tells blygoth that the gap is filled.

### What readers see

The marks and your request are never published. A thin dashed line shows where the text of the AI starts, and another where it ends. Beside the text, readers see that it was written with AI, and from which posts and web pages. On a phone the words stand below it, as here:

<figure class="example">
<figcaption>A sample, because no post on Ivo's Blyg has such a passage</figcaption>
<p>My own words before it.</p>
<div class="blyg-tk-gen">
<p class="ai-label">Written with AI from <a data-preview="A note about gentle guides" data-about="Note" href="#what-readers-see">A note about gentle guides</a> and <a data-preview="Internal and external references" data-about="Note" href="#what-readers-see">Internal and external references</a>, as stated by the author</p>
<p>A guide helps most when it goes one step at a time, and links that look different show where they lead.</p>
</div>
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
