# Changelog

All notable changes to blygoth are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Copies on Discord, in the server and channel that a post chooses, or in the default one
- `copies: link` sends only the title of a post and its link to the networks, for one post or, in `settings.json`, for all
- A thread can be named by its title, or a part of it, when you add a note
- For Obsidian, a template for each thread, to look threads up by title
- Settings for Obsidian in the template repository: new notes go to `posts`, templates come from `templates`, and the list that opens with `[[` offers only posts
- Posts can be found in Obsidian by title, or by their first words: Publish writes them as an alias at the top of the file. Your own aliases stay

- `pin: now` keeps the current version of a post online for good. In Obsidian, insert the template `Pin this version`. The line disappears once it is done, and the report says what was pinned
- An older version can be pinned afterwards, by its number, if the repository of the website still has it

### Changed

- Dates of posts now have the time. Readers see it in their own time zone, which is named when they point at it. Without scripts it is in the `timezone` of `settings.json`, with its name
- Links to the blyg's own posts have a dashed underline. Pointing at one, or reaching it with the keyboard, shows the title of the thread, or the first words of the note, and the date
- The front page shows what is new in a thread: how it opens, a link to the whole thread, the newest note and its date. The number of notes now includes the opening
- A note that was changed says so in its thread and on the front page, with the date

### Fixed

- The regular check now also starts where GitHub's own timer does not: Dependabot starts it every three hours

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

[Unreleased]: https://github.com/kvistgaard/blygoth/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/kvistgaard/blygoth/releases/tag/v0.1.0
