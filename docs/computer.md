# On a computer

Blygoth also runs without GitHub, on any computer with [Node.js](https://nodejs.org/) 22 or later. There are no packages to install. You need this only if you want to host your blyg yourself, or to look at it before you publish.

```bash
git clone https://github.com/kvistgaard/blygoth
cp -r blygoth/setup/blygoth-data my-blyg   # the template, for your posts and settings
cd my-blyg
export BLYG_FOLDER=../my-site              # where the site is written
node ../blygoth/bin/blygoth.js new         # starts a note
node ../blygoth/bin/blygoth.js publish     # writes the site
node ../blygoth/bin/blygoth.js             # lists all commands
```

Fill in `settings.json`, as in [step 2 of the setup](setup.md#2-create-the-repository-for-your-posts), before you publish.

## For other programs

Other programs can write posts too, because a post is only a text file in the folder `posts`.

- After each run, `data/published.json` says for every published file which version is online, and for any file what is wrong with it. A new draft is not in it.
- Lines at the top of a post that begin with `x-` are ignored, so a program can keep its own notes there.
