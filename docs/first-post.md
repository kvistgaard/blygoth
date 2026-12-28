# Your first post

This page takes you through one short note, in the browser. It takes a few minutes.

## Write it

1. On GitHub, open the repository with your posts. Under the list of files you see a few links. Click **New note**.
2. GitHub opens a new file with this in it:

   ```markdown
   ---
   state: draft
   networks:
   ---
   Write here.
   ```

3. At the top, give the file a name that ends in `.md`, such as `hello.md`. Readers never see it.
4. Replace *Write here.* with your note.

The lines between the two rows of hyphens are the settings of the post. `networks` is for [copies on social networks](networks.md) and can stay empty. The text below them is what people read.

## Publish it

1. Change `state: draft` to `state: publish`.
2. Click **Commit changes**. *Commit* is GitHub's word for saving. A small window opens, and you can leave everything in it as it is:

   | Field | What to enter |
   |---|---|
   | **Commit message** | Leave what is there. It is a label for this change, and only you see it. |
   | **Extended description** | Nothing. It can stay empty. |
   | **Commit directly to the `main` branch** | Leave it chosen. With the other choice, a new branch, the post is not published. |

3. Click **Commit changes** in the window.

That is all. After a few minutes your note is at the address that you chose for your blyg.

## See what happened

In the repository with your posts, click the tab **Actions** at the top. Each time you save a post, a run called **Publish** appears there. Click on it to read what was published, with links.

If something in the post is not right, the run says what to correct, and GitHub sends you an e-mail. The posts that were fine are published all the same.

## What changed in your file

Look at the file again and you will find new lines at the top:

```markdown
---
id: 396eqw97mtpg4f7gzy960xk61f
state: publish
networks:
aliases:
  - "The first words of your note"
---
```

Blygoth wrote them. The `id` is the permanent name of your post, so don't change it. The `aliases` help Obsidian to find the post.

## Next steps

Choose where you want to write: [on GitHub](github.md) or [in Obsidian](obsidian.md).
