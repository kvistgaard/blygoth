# Set up your blyg

You do this once. You need:

- a [GitHub account](https://github.com/signup)
- [Git](https://git-scm.com/downloads) on your computer. On Windows it comes with a program called Git Bash; use that for the commands below.

Both are free. Your posts will be in a private repository, where GitHub gives you a certain amount of computing time each month. Blygoth stays within what a free account has.

Write your own GitHub name wherever you see `you`.

You will meet two words of GitHub. A *repository* is a folder that GitHub keeps for you, with all its older versions. *Settings* are the settings of one repository: open the repository and click the last tab in the row at the top. They are not the same as the settings of your account, behind your picture.

## 1. Prepare the website

Skip this step if you already have a site on GitHub Pages.

1. Open [GitHub's page for a new repository](https://github.com/new), and fill in the form:

   | Field | What to enter |
   |---|---|
   | **Owner** | Your name on GitHub, which is there already |
   | **Repository name** | `you.github.io`, with your name on GitHub in place of `you` |
   | **Description** | Nothing. It can stay empty. |
   | Visibility | **Public** |
   | **Add README** | Turn it on |
   | **.gitignore** and the licence | Leave them as they are |

   If there are other fields, leave them as they are. Click **Create repository**.
2. In that repository, click the tab **Settings**, and then **Pages** in the column on the left.
3. Under **Source**, choose **Deploy from a branch**. Under **Branch**, choose `main` and `/ (root)`. Click **Save**. The field **Custom domain** can stay empty.

## 2. Create the repository for your posts

1. Open [the page for a new repository](https://github.com/new) again. Fill in the form as before, with two differences:

   | Field | What to enter |
   |---|---|
   | **Repository name** | `my-blyg` |
   | Visibility | **Private**, because your drafts will be in it |

   Turn on **Add README** here too, leave the rest as it is, and click **Create repository**.

   `my-blyg` is only an example. You can choose another name, but then write yours wherever this guide says `my-blyg`.
2. Copy the template into it. The template is a set of files to start with, and blygoth keeps it in its folder `setup/blygoth-data`. The third line below copies what is in that folder into your own repository. Open a terminal, which is a window where you enter commands: on Windows the program Git Bash, on a Mac the program Terminal. Enter these lines one by one, with **Enter** after each. In Git Bash, paste with the right mouse button and **Paste**, because **Ctrl+V** doesn't work there.

   ```bash
   git clone https://github.com/kvistgaard/blygoth
   git clone https://github.com/you/my-blyg
   cp -r blygoth/setup/blygoth-data/. my-blyg
   ```

   GitHub may ask you to sign in. On Windows a window opens for it. On a Mac or on Linux, install [GitHub's own command](https://cli.github.com/) first, enter `gh auth login` and answer its questions.

   You now have a folder `my-blyg` on your computer. It is in your own folder, the one with your name, unless you opened the terminal somewhere else.

3. Open the file `settings.json` in that folder with a text editor, such as Notepad. Change only what stands between the quotation marks:

   | Setting | What to write |
   |---|---|
   | `origin` | The address of your blyg, such as `https://you.github.io/blyg/`. If your site has a domain of its own, use that, such as `https://example.com/blyg/`. Choose it well: it can't be changed after your first post. |
   | `title`, `subtitle` | What stands at the top of the page |
   | `author` | Your name, and your homepage as `url`. If you have no homepage, use the address of your blyg. The `id` is an address that stands for you, such as `https://example.com/#me` or your ORCID address. If you have none, use the `url` with `#me` at the end. |
   | `language`, `timezone` | Such as `en` and `Europe/Paris` |
   | `works`, `copies`, `x_limit` | Leave them as they are. You can [change them later](settings.md#settings-of-your-blyg). |

4. Send it to GitHub, in the same terminal:

   ```bash
   cd my-blyg
   git add -A
   git commit -m "Set up my blyg"
   git push
   cd ..
   ```

   If Git answers "Please tell me who you are", it needs a name and an e-mail address for its records. Enter the two lines that it shows, with your own, and then the last three lines above again, from `git commit` on.

## 3. Let blygoth write to the website

Blygoth needs a key to put pages into your website. The key has two halves, like a lock and the key to it. The lock goes to the repository of your website, and the key to the repository with your posts.

1. Make both halves. In the terminal, enter:

   ```bash
   ssh-keygen -t ed25519 -N "" -f blyg-key
   ```

   This creates two files: `blyg-key.pub` is the lock, and `blyg-key` is the key.

2. Put the lock on your **website**:

   - Enter `cat blyg-key.pub` in the terminal. It shows one long line, which starts with `ssh-ed25519`. Copy it.
   - On GitHub, open the repository `you.github.io`. Click **Settings**, and then **Deploy keys** in the column on the left.
   - Click **Add deploy key**. As **Title**, enter `blygoth`. Into the field **Key**, paste the line.
   - Tick **Allow write access**, and click **Add key**.

3. Give the key to the repository with **your posts**. GitHub keeps it as a *secret*, which nobody can read again after you save it:

   - Enter `cat blyg-key` in the terminal. Copy everything that it shows, with the first line, `-----BEGIN OPENSSH PRIVATE KEY-----`, and the last one, `-----END OPENSSH PRIVATE KEY-----`.
   - On GitHub, open the repository `my-blyg`. Click **Settings**, then **Secrets and variables** in the column on the left, and then **Actions** below it.
   - On the tab **Secrets**, click **New repository secret**.
   - In the field **Name**, enter `WEBSITE_KEY`. Into the field **Secret**, paste what you copied.
   - Click **Add secret**.

4. Say where your website is. On the same page, click the tab **Variables**, beside **Secrets**. For each line of this table, click **New repository variable**, enter the name and the value, and click **Add variable**:

   | Name | Value |
   |---|---|
   | `WEBSITE_REPOSITORY` | `you/you.github.io` |
   | `WEBSITE_FOLDER` | `blyg`, the same word as at the end of your `origin`. If you already had a site and GitHub Pages shows its folder `docs`, write `docs/blyg`. |

5. Delete both files from your computer, because nobody else should have them. In the terminal, enter:

   ```bash
   rm blyg-key blyg-key.pub
   ```

6. Test the key. In the repository `my-blyg`, click the tab **Actions** at the top, and then **Test the website key** on the left. Click **Run workflow**, and in the small window that opens **Run workflow** again, without changing the branch. After a moment a line appears in the list. A green tick beside it means that the key works.

## 4. Switch publishing on

1. In the repository `my-blyg`, click **Settings**, then **Secrets and variables** on the left, and then **Actions**.
2. Click the tab **Variables**, and then **New repository variable**.
3. In the field **Name**, enter `BLYG_PUBLISH`. In the field **Value**, enter `yes`.
4. Click **Add variable**.

Nothing is online yet. Your blyg appears with [your first post](first-post.md).

## Without GitHub, on a computer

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

Fill in `settings.json`, as in [step 2 of the setup](#2-create-the-repository-for-your-posts), before you publish.
