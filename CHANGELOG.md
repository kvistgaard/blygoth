# Changelog

All notable changes to blygoth are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Search in the user guide
- A text written with AI can name the web pages it draws on
- The page of a note in a thread links to the thread
- The reading page lists the blygs on blygger.com, each with a button to follow it
- The reading page can show the posts of one site, and does so when you have just followed it
- A button in Obsidian that fills a gap for AI, with Claude Code on your own computer
- A list of your pictures in Obsidian, which opens when you type `![`
- Obsidian asks what a picture shows when you add it
- Code is shown in colours when its language is named, as on GitHub
- Notes and threads can be written and changed on the reading page, on a phone too, with live preview, pictures and cross-posting, from each device that you approved once with your fingerprint or on GitHub
- Drafts can be opened while writing on the reading page, and deleted there
- Scheduled posts can be opened while writing on the reading page, and their number is shown
- While a gap for AI is open, the reading page says so, and its button says “Fill the gap” instead of “Publish”
- “Fill the gap” on the reading page lets Claude write the text, on a phone too, with your own Claude plan
- The reading page takes the next note while the last one goes online, and says what it waits for when you can’t publish
- While you write on the reading page, the text looks as it will on the blyg, and one Enter begins a new paragraph
- Ctrl+K adds a link and Ctrl+U a picture while you write on the reading page
- Typing `[[` on the reading page finds a thread and links to it, and typing `((` finds a note and shows its text in the post
- A note shown within another post, `![[name]]`, follows its changes
- A note can show all of another note, `![[name]]` on a line of its own, with its pictures and links; other readers get its words as a link
- Copies on the networks have the address of a note that is shown in a note or thread, and not its words
- A note or thread says where else on the blyg it is referenced, in the margin or, on a phone, below it, and while it is being written
- The reading page keeps your posts in the browser, so it opens quickly with thousands of them
- The buttons for formatting on the reading page can be switched off on a computer with `"writing_toolbar": false`
- A response to a post in the reader can be written on the reading page
- On the reading page, a post or only some words of it can be quoted in a thread
- The reading page offers to install itself on a phone
- A post can be scheduled for a day and time, on the reading page or with `publish at:` in its file, and its copies follow it

### Changed

- The label of a passage by AI says only “Written with AI” and from what
- The reading page looks and works like an app, in one way on a phone and in another on a computer
- One click stops following a site
- The icon of the reading page on a phone is the logo of blygoth
- With the plugin, a picture dragged or pasted in Obsidian is written with its place, `![](../pictures/name.png)`
- The theme switch is a word at the bottom right of the page: auto, light or dark
- The reading page has four parts: Posts, Saved, Follow and your blyg
- The blyg and the reading page say “note” or “thread” for what you write, and “post” only for what can be either or comes from others
- The first visit to the reading page starts with what the page is for
- A quote is cross-posted in quotation marks, or as a quote on Discord
- A text written with AI is not cross-posted: a link to the post stands in its place
- Two thin dashed lines show where a text written with AI starts and ends
- On a wide screen, the words about a text written with AI always stand beside it
- The Obsidian template for a gap for AI is now a whole note, which can also go into a thread

### Fixed

- A link to an address with brackets in it is cross-posted without a stray bracket
- A drawing in ink is light in the dark theme however the PNG was saved
- Saved posts also go when their author withdraws them after you stopped following

## [0.2.0] – 2026-12-29

### Added

- A user guide, step by step, at https://kvistgaard.github.io/blygoth/
- Cross-posting to Discord, in the server and channel that you choose for each post
- Cross-posting to Nostr
- `copies: link` cross-posts only the title and the link of a post
- `copies: thread` cross-posts a long post in full, as a thread on Bluesky and Mastodon
- `copies: no link` cross-posts the whole text of a post without a link
- A choice of what is cross-posted to each network, in `settings.json` or in a post, such as `linkedin: no link`
- `x_limit` in `settings.json` for the number of characters that your X account allows
- Cross-posting a long post to X as a thread
- The Obsidian templates show what you can choose for cross-posting a long post
- Adding a note to a thread by the thread's title
- `pin: now` to keep the current version of a post online for good
- Pinning of older versions, by their number
- Previews of links to your own posts, which now have a dashed underline
- Linking to posts in Obsidian by title or first words
- Linking to a new thread in Obsidian by its title, with `[[##`
- Only posts in Obsidian's list of links
- Obsidian templates for pinning and for adding a note to each thread
- Obsidian settings in the template repository
- New notes in Obsidian go to `posts`, named by date and time
- Pictures dragged or pasted into a post in Obsidian, such as `![[name.png]]`
- A list of responses from other blygs under a post, if you switch it on
- The number of quotes and mentions of a post on the front page
- A permalink for each note in a thread
- A subtitle with several lines, written as a list in `settings.json`
- A private page for reading what you follow, on your phone and computer
- Following a site with one click in the browser, or with Share on Android
- An icon on the reading page that starts a response to a post
- Saving posts in a private list on the reading page
- "Quoting" and the author's name under a post quoted from another blyg
- A report in `data/published.json` with the version or the problem of each post
- Gaps in a post for AI to fill from posts that you name, with a label for readers
- Lines that begin with `x-` at the top of a post, for other clients
- Hoppers: lists of posts on one subject, chosen in each post and private until you make them public
- A page and a feed for each public hopper, and links to them on the front page when there are at least three
- A public hopper keeps its address when you rename its file
- Drawings in black ink (PNG with 16 greys) turn light in the dark theme
- A picture alone in a gap for AI has no label
- An Obsidian plugin, switched off, that counts characters and shows where a post is cut when it is cross-posted

### Changed

- The README is short, and the details are in the user guide
- The front page shows how a thread opens, its newest note and the number of notes
- Changed notes in a thread say when they were changed
- A cross-posted thread starts with its opening text, and its title stays on your blyg
- Dates of posts are shorter and have the time, in the reader's own time zone
- The subtitle is in the style of the margin, no longer in italics
- Quotes are in dark grey, with a thicker line beside them
- The theme switch always changes the look at the first press, and says what the next press brings
- A regular check that finds nothing new saves its own notes only once a night

### Fixed

- The regular check also starts when GitHub's own timer does not
- Links to posts without words of their own no longer vanish when a post is cross-posted
- `CLAUDE.md` is no longer in Obsidian's list of links
- Saving a draft no longer adds a commit of blygoth's own

## [0.1.0] – 2026-12-26

### Added

- Notes and threads written as Markdown files, on GitHub or in any editor
- Templates for writing in Obsidian
- A static site with an RSS feed and Blygger 0.4 files
- Versions of a post, with a note on what changed
- Pinned versions that stay online
- Withdrawal of a post
- Quotes of whole posts or of selected words, also from other blygs
- Threads that grow with each new note
- Posts kept at the top
- Removal of places and other private data from pictures
- Light and dark mode
- Copies on Bluesky and Mastodon, and through Buffer on Substack Notes, X and LinkedIn
- Links from a post to its copies
- A reader for blygs, their public lists, and RSS and Atom feeds
- Mentions of your posts in other blygs, also as JSON-LD in `data/mentions.jsonld`
- A GitHub issue for each new quote, answer or link to your posts
- Webmentions to the blygs you mention
- JSON-LD in every page, and `posts.jsonld` for the whole blyg
- `link_to_blygoth` in the settings, to name blygoth without a link
- Reports on GitHub of what was published and what to correct
- GitHub workflows to publish, to check for new posts, and to follow a blyg

[Unreleased]: https://github.com/kvistgaard/blygoth/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/kvistgaard/blygoth/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/kvistgaard/blygoth/releases/tag/v0.1.0
