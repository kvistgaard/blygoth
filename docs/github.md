# On GitHub

You need only a browser, on a computer or a phone. Everything happens in the repository with your posts.

## Write a note

1. Open the repository and click **New note**.
2. Give the file a name that ends in `.md`.
3. Write your text below the settings.
4. Click **Commit changes**.

The note is now a saved draft. Nobody else can see it.

## Publish

1. Open the file in the folder `posts`, and click the pencil to edit it.
2. Change `state: draft` to `state: publish`.
3. Click **Commit changes**.

You can also write `publish` from the start.

## Start a thread

Click **New thread** instead. The text begins with a title:

```markdown
---
state: draft
networks:
---
# The title of the thread

The opening of the thread.
```

You can publish a thread with only its title, and add the text later as notes.

## Add a note to a thread

1. Click **Add a note to a thread**.
2. After `thread:`, write the title of the thread, or a part of it:

   ```markdown
   ---
   state: publish
   thread: building bly
   networks:
   ---
   One more thing about this.
   ```

If the words fit several threads, or none, nothing is published, and the run under **Actions** lists the threads you have.

## Send copies to social networks

Write the names of the networks after `networks:`.

```markdown
networks: bluesky mastodon
```

This works after you [connect your accounts](networks.md). You need nothing else: blygoth chooses what suits each network, such as the beginning of a long post with a link to the whole. If you want something else, [choose what is sent](copies.md).

## Add a picture

1. If you are in the middle of a post, save it first as a draft, with **Commit changes**. Otherwise you lose what you have written.
2. In the repository, click **Upload a picture**, drop the file there and click **Commit changes**.
3. Open your post again in the folder `posts`, and click the pencil. Where the picture belongs, write what the picture shows and the name of its file:

   ```markdown
   ![A path through the woods](../pictures/woods.jpg)
   ```

Don't paste a picture into GitHub's editor. GitHub would keep it in a place that only you can see. More in [Pictures](links-and-quotes.md#pictures).

## Link to another post of yours

Write the name of its file in double square brackets:

```markdown
I wrote about this in [[building-blygoth]].
```

## Change a post

1. Open the file and click the pencil.
2. Change the text.
3. If you like, say what changed, in a line at the top: `note: Corrected the date`. Readers see it.
4. Click **Commit changes**.

## Pin or withdraw a post

Add `pin: now` to the settings to keep the current version online for good, or change the state to `withdrawn` to take the post down. Read [Change, pin, withdraw](change.md) first, because a pin can't be taken back.
