# Change, pin, withdraw

## Change a post

Change the text in its file and save it on GitHub. The post keeps its address, and gets a new version number.

If you want to tell readers what changed, add a line to the settings:

```markdown
note: Corrected the date
```

It stands beside the post, and everybody can read it. Write a new note for each change. An old one that you leave there is not shown again.

If you need more time for a change, set the post to `state: draft` while you work on it. The version that is online stays there until you write `publish` again.

What happens to the copies on social networks is in [Choose what is sent](copies.md#when-you-change-or-withdraw-a-post).

## Pin a version

When you change a post, the old version is no longer on your blyg. Sometimes it should be, for example because somebody cites it. A pinned version stays online for good, at an address of its own.

To pin the version that is online now, add this line, or in Obsidian insert the template **Pin this version**:

```markdown
pin: now
```

To pin an older version, write its number instead, such as `pin: 1`. When it is done, blygoth takes the line out again.

**A pin can't be taken back.** It is a promise to those who cite you.

## Withdraw a post

To take a post down, change its state:

```markdown
state: withdrawn
```

Its page then says that the post was withdrawn. Versions that you pinned stay online.

Deleting the file is not the same. It changes nothing online, and you lose the means to change the post.
