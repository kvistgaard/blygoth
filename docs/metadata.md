# Metadata

You can skip this page, unless you work with knowledge graphs. Everything here happens by itself.

- Each page describes its post in JSON-LD, with [schema.org](https://schema.org/) and Dublin Core.
- The file `posts.jsonld` on your blyg holds the descriptions of all posts, for a knowledge graph to load. See [the one of Ivo's Blyg](https://velitchkov.eu/blyg/posts.jsonld).
- In the repository with your posts, `data/mentions.jsonld` says which posts elsewhere mention yours. It is private.

## What you can add

**Who you are.** The `id` of the author in `settings.json` is the IRI that stands for you in all this data. Use the same one everywhere.

**Your other works.** List the sites where they are, and links to them are recorded as links to works of yours:

```json
"works": [{ "prefix": "https://example.com/essays/" }]
```

**What a post is about.** Give addresses of concepts in its settings:

```markdown
topics: https://example.com/concepts/gardening
```
