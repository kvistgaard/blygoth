# If something goes wrong

In the repository with your posts, click the tab **Actions** at the top. Click the newest run called **Publish**. Its page says what was published, what was not, and why.

## My post is not online

- **The run says that publishing is switched off.** Do [step 4 of the setup](setup.md#4-switch-publishing-on).
- **The post is listed under *Drafts*.** Write `state: publish` at the top.
- **There is no new run.** The file is not on GitHub yet, or it is not in the folder `posts`. In Obsidian, send it to GitHub.
- **The run is green, but the page is old.** GitHub Pages needs a few minutes. Load the page again.

## What the messages mean

| The run says | What to do |
|---|---|
| "… is not a setting of a post" | A word at the top is misspelled. The message lists the right ones. |
| "The settings at the top need a line with exactly three hyphens" | Put `---` above and below the settings. |
| "No thread has … in its title" | Write another part of the title. The message lists your threads. |
| "Several threads fit" | Write more of the title. |
| "… is missing. Upload the picture" | Check the name of the file. Capital letters count. |
| "A gap is not filled yet" | Fill the [gap for AI](links-and-quotes.md#let-ai-fill-a-gap), or take it out. |
| "… has the same id" | You copied a file. Delete the line with `id` from the new one. |
| "This was published as a note and stays one" | You added a title to a note. Take it out, or start a new thread. |

## My hopper is not on my blyg

A new hopper is private. Change its file in the folder `hoppers` to `state: public`. If you set up your blyg before there were hoppers, compare the line `paths` in `.github/workflows/publish.yml` with [the one in the template](https://github.com/kvistgaard/blygoth/blob/main/setup/blygoth-data/.github/workflows/publish.yml): it needs `"hoppers/**"`.

## A copy did not arrive

In the run called **Publish**, click the box **publish**. The lines that appear say which network refused the copy, and why. If a network could not be reached, blygoth tries again later by itself.

If the network is not mentioned there at all, blygoth has no key for it, or the name of the secret or variable is misspelled. See [Try it](networks.md#try-it).

If it says that the key is wrong, make a new one, as in [Connect your accounts](networks.md), and [replace the old one](networks.md#replace-a-key).

## GitHub refuses what I send from my computer

Blygoth wrote something into your files in the meantime. Bring your folder up to date first (**Git: Pull** in Obsidian, or **Fetch origin** and **Pull origin** in GitHub Desktop), and send again.

## It is something else

[Open an issue](https://github.com/kvistgaard/blygoth/issues) and say what you did and what the run says. Never put a key in it.
