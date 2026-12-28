# Let AI fill a gap

You write your posts. But sometimes a paragraph is missing that an AI could write from your own posts, such as a summary of the last three. You can leave a gap for it. Blygoth itself needs no AI and doesn't use one.

## Mark the gap

Put two marks on lines of their own, and between them say what you want. Name the posts to draw on:

```markdown
[TK]
One paragraph that sums up [[first post]] and [[second post]]
[/TK]
```

In Obsidian, insert the template **Gap for AI**.

A post with an empty gap is not published, so you can't forget it.

## Have it filled

Ask an AI that can edit your repository, such as Claude Code, to fill the gap. The file `CLAUDE.md` in your repository tells it the rules:

- It uses only the posts that you named.
- It changes nothing outside the marks.
- It sets the post to `draft`.

Read the text and change what you like. Then publish the post yourself.

## What readers see

The marks and your request are never published. Beside the text, readers see that it was written with AI, and from which posts. On a phone, and near the top of a post, the words stand below it, as here:

<figure class="example">
<figcaption>A sample, because no post on Ivo's Blyg has such a passage</figcaption>
<p>My own words before it.</p>
<div class="blyg-tk-gen">
<p>A guide helps most when it goes one step at a time, and links that look different show where they lead.</p>
</div>
<p class="ai-label">Written with AI from <a data-preview="A note about gentle guides" data-about="Note" href="#what-readers-see">A note about gentle guides</a> and <a data-preview="Internal and external references" data-about="Note" href="#what-readers-see">Internal and external references</a>, as stated by the author</p>
<p>My own words after it.</p>
</figure>

Social networks have no place for such a label. So they get only the title and the link of a post with AI text.

The label is for text. A gap can also be filled with only a picture, such as a diagram. Then there is no label, and the post goes to the networks like any other, with the picture.

If you change one of the posts it draws on, blygoth tells you that the passage may be out of date. It changes nothing by itself.
