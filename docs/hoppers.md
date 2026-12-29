# Hoppers

A hopper is a list of your posts on one subject. A thread has a beginning, and its notes follow one another. A hopper only collects: it can hold notes from different threads, single notes and whole threads, and one post can be in several hoppers.

[Never Push On a String](https://venkateshrao.com/blyg/h/never-push-on-a-string/) on Venkatesh Rao's blyg shows what a hopper can be: ideas for a book, collected one at a time.

## Put a post in a hopper

Write the name of the hopper in the settings of the post:

```markdown
hoppers: Gardening
```

A name can have spaces and capital letters, such as *Slow reading*. For several hoppers, put a comma between the names: `hoppers: Gardening, Slow reading`. You can do this with a new post or with one that is already online. The post gets no new version, because its text stays the same.

In Obsidian, click beside `hoppers`. You see the names you have used before, and you can choose one or type a new one.

![The line hoppers in Obsidian, with a list of two names to choose from: Gardening and Slow reading](assets/pictures/obsidian-hoppers.png)

## Start a hopper

Use a new name in a post, and publish the post. Blygoth then makes a file for the hopper in the folder `hoppers` of the repository with your posts, such as `hoppers/Gardening.md`.

A new hopper is private. Nothing on your blyg mentions it, so you can collect posts in it for as long as you like. If you misspelled a name, correct it in the post. The file with the wrong name goes away by itself, unless you wrote something in it.

## Make it public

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

## Rename a hopper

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
