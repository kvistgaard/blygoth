# In Obsidian

[Obsidian](https://obsidian.md/) is a free program for notes on your computer. [Download](https://obsidian.md/download) and install it first. The template that you copied during the [setup](setup.md) already has the right settings for it.

## Open your posts

1. In Obsidian, choose **Open folder as vault**.
2. Choose the folder with your posts, which is `my-blyg` or the name that you chose in the [setup](setup.md#2-create-the-repository-for-your-posts).
3. Obsidian asks whether you trust the author of this vault. *Vault* is its word for a folder with notes. It asks because the template brings a small plugin of blygoth's own, which is switched off. Click **Trust author and enable plugins**. This does not switch the plugin on; [you can do that later](#let-blygoth-help-while-you-write), if you want it.

Open exactly that folder, and not a folder that contains it. Otherwise the templates and the settings are not found.

## Connect Obsidian with GitHub

Your files are on your computer, and blygoth looks for them on GitHub. So they have to travel. Choose one way:

- **A plugin in Obsidian.** Open **Settings → Community plugins**. If you see **Exit Restricted mode** or **Turn on community plugins**, click it. Then click **Browse**, search for **Git**, click **Install** and then **Enable**. You can leave the settings of the plugin as they are. Then one command does everything: press **Ctrl+P**, type `commit-and-sync` and press **Enter**. The makers of the plugin don't recommend it for phones.
- **[GitHub Desktop](https://desktop.github.com/).** Install it and sign in. Choose **File → Add local repository**, and then the folder `my-blyg`. You do this once. After you write, enter a few words in the field **Summary**, such as *New note*, which only you see. The field **Description** can stay empty. Click **Commit to main** and then **Push origin**.

In the rest of this page, *send it to GitHub* means one of these two.

Before you change a post that is already online, bring your folder up to date: with the command **Git: Pull**, or with **Fetch origin** in GitHub Desktop. Blygoth writes a few lines into your files when it publishes them, and you want to have those first.

On a Mac, press **Cmd** instead of **Ctrl**.

## Write a note

1. Press **Ctrl+N**. The new note is in the folder `posts`, and its name is the date and time. The button **Create new unique note** in the bar on the left does the same.
2. Press **Enter** to go from the name to the text.
3. Press **Ctrl+P**, type `insert template` and press **Enter**.
4. Choose **Note**.

![The list of templates in Obsidian: Note in a thread, Note in Building blygoth, Note in Erewhon notes, Note with a gap for AI, Note, Pin this version, Thread](assets/pictures/obsidian-templates.png)

The settings of the post appear at the top, and you write below them.

The pencil icon in Obsidian also makes a note, but calls it *Untitled*. If **Ctrl+N** does that too, close Obsidian and open it again, so that it reads the settings of the template.

## Publish

Change `draft` to `publish` beside `state`, and send it to GitHub. After a few minutes the post is on your blyg.

## Start a thread

Do the same, but choose the template **Thread**, and write your title in place of the word *Title*.

You can publish a thread with only its title, and add the text later as notes.

## Add a note to a thread

After a thread is published, it has a template of its own. In the picture above you see **Note in Building blygoth** and **Note in Erewhon notes**, for two threads on Ivo's Blyg. Choose the one for your thread, and the line `thread` is filled in:

![A new note in Obsidian, with the settings state, thread, networks, copies and hoppers above the text. The thread is building-blygoth. Below copies stands what each choice sends.](assets/pictures/obsidian-note.png)

If the template is not there yet, bring your folder up to date.

A thread that you have not published yet has no such template. Use **Note in a thread** instead, and write a part of the title beside `thread`.

## Send copies to social networks

Write the names of the networks beside `networks`, with a space between them, such as `bluesky mastodon`. This works after you [connect your accounts](networks.md).

The next line, `copies`, can stay empty. Blygoth then chooses [what suits each network](copies.md#if-you-leave-copies-empty). To change that for one post, write one of the four words that stand there, with what each one sends.

To change it for one network only, click **Add property**, write the name of the network, such as `linkedin`, and beside it one of the same words. [Choose what is sent](copies.md) shows examples.

## Put a post in a hopper

Click beside `hoppers` and choose a name, or type a new one. [Hoppers](notes-and-threads.md#hoppers) are lists of posts on one subject, and they stay private until you make them public.

## Link to another post of yours

Type `[[` and a part of its title or of its first words. Obsidian lists the posts that fit, and nothing but posts:

![Typing two square brackets and the letters Buil, with a list of matching posts](assets/pictures/obsidian-link.png)

The list knows the title or first words of a post after you publish it and bring your folder up to date. To link to a new thread before that, type `[[##` and a part of its title.

## Add a picture

Drag the picture into the text of your post, or copy it and paste it there. Obsidian puts the file into the folder `pictures`.

If [the plugin of blygoth](#let-blygoth-help-while-you-write) is switched on, a small window asks what the picture shows, for people who can't see it. Write a few words and press **Enter**. To use a picture that is already in the folder, type `![` and choose it from the list:

![The beginning of a line in Obsidian, and below it a list of three pictures, each with a small preview: woods.jpg, garden.jpg and cross-posting.png](assets/pictures/obsidian-pictures.png)

Without the plugin, Obsidian writes the first of these lines. Leave it as it is, or add what the picture shows, as in the second:

```markdown
![[woods.jpg]]
![[woods.jpg|A path through the woods]]
```

The picture has to be a JPEG, PNG, GIF or WebP file. More in [Pictures](links-and-quotes.md#pictures).

If you set up your blyg before 29 December 2026, first tell Obsidian where pictures go: open **Settings → Files and links**. Beside **Default location for new attachments**, choose **In the folder specified below**. In the field **Attachment folder path** below it, enter `pictures`.

## Change a post

1. Bring your folder up to date.
2. Change the text.
3. If you like, say what changed: click **Add property**, call it `note`, and write a few words. Readers see them.
4. Send it to GitHub.

## Pin or withdraw a post

To keep the current version online for good, insert the template **Pin this version** into the post. To take a post down, change its `state` to `withdrawn`. Read [Change, pin, withdraw](change.md) first, because a pin can't be taken back.

## Let blygoth help while you write

You can skip this. Everything on this page works without it. The template brings a plugin, which is an addition to Obsidian. It sends nothing anywhere, unless you click its button **Fill with AI**. When it is on:

- **Ctrl+N** and the pencil icon both make a note with the date and time as its name, and the list of templates opens at once.
- The bar at the bottom of the window counts the characters for each network of the post, such as *Bluesky 214 / 300*.
- A small pair of scissors in the text shows where the copy for a network is cut, or where its next part begins.
- A new thread can be linked to by its title, and has a template of its own, before you publish it.
- When you [add a picture](#add-a-picture), it asks what the picture shows, and after `![` it lists the pictures that you have.
- The button **Fill with AI** writes a passage that you [left open for AI](links-and-quotes.md#let-ai-fill-a-gap). It needs Claude Code on your computer.

To switch it on:

1. Open the settings of Obsidian, with the cogwheel at the bottom left.
2. Click **Community plugins** in the column on the left. If you see **Exit Restricted mode** or **Turn on community plugins**, click it.
3. Under **Installed plugins**, click the switch beside **blygoth**.

To switch it off, click the same switch again.

For Mastodon it counts up to 500 characters, which most servers allow. If your server allows more, blygoth sends more than the plugin shows.

If you set up your blyg before 1 January 2027, you may have an older plugin or none. To get the new one, download [blygoth as a ZIP file](https://github.com/kvistgaard/blygoth/archive/refs/heads/main.zip) and unpack it. Inside, open `setup`, `blygoth-data`, `.obsidian` and `plugins`, and copy the folder `blygoth` into the folder `.obsidian/plugins` of `my-blyg`. If there is no folder `plugins`, make it first. If there is an older folder `blygoth`, replace it. Copy the file `Note with a gap for AI.md` too, from the folder `templates` in `blygoth-data` into the folder `templates` of `my-blyg`, and delete `Gap for AI.md` there if you have it. Folders that begin with a dot are hidden: on a Mac, press **Cmd+Shift+.** to see them; on Windows, choose **View → Show → Hidden items**. Then close Obsidian and open it again.
