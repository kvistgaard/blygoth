# Follow and respond

**On this page**

- toc
{:toc}

## Follow and read

A *feed* is a file in which a site lists its new posts for other programs. The usual kind is called RSS, and every blyg has one. So you can follow a blyg with any RSS reader. If you already use one, you can stay with it: it shows the posts of a blyg like those of any other site.

Blygoth has a reader too, your *reading page*. It is a page of your blyg that only you can open. It is not only for blygs: you can follow any site there that has an RSS or Atom feed. Blygoth collects the new posts every few hours.

With blygs, your reading page does more than an ordinary reader. You can quote a post in a response with one click. A post that changes, or a thread that grows, is there once, in its newest version, while other readers usually list it again each time. And a post that its author withdraws disappears.

If you have no reading page yet, [prepare it](#prepare-your-reading-page) first. You do this once.

### Follow a site

You are on a blyg or another site, and you want to read what comes next.

**On a computer:**

1. Click **RSS** on the site. On a blyg made with blygoth it is at the bottom of the page. The browser shows the feed, which looks like code, or on some sites like a simple list.
2. Click **Follow** in your bookmarks bar.
3. Your reading page opens and asks whether you want to follow this site. Click **Follow**.

After about half a minute, you see the posts of that site.

If you don't find **RSS** on a site, click **Follow** in your bookmarks bar all the same. Many sites have a feed without showing it, and blygoth looks for it. If the browser downloads the feed instead of showing it, go back to the site and click **Follow** there.

**On an Android phone:**

1. On the site, open the menu of the browser and choose **Share**, and then blygoth.
2. Your reading page asks whether you want to follow this site. Tap **Follow**.

**On any device,** you can also copy the address of the site, open **Follow** on your reading page, enter the address in the field at the top and click **Follow**.

### Read, save and respond

Open your reading page. Under **Posts** are the new posts of all the sites that you follow. Click the name above a post to see only the posts of that site, and **Posts** to see all of them again.

Under each post are these icons:

- **The arrow** starts a response. If you [prepared writing on the page](phone.md#prepare-it), it opens there. Otherwise, a new draft opens on GitHub that already quotes the post, or for a site that is not a blyg, names its address. Write your text, change `draft` to `publish` and click **Commit changes**.
- **The quotation marks** quote the post in one of your threads. You see them under the posts of blygs, once you prepared writing on the page.
- **The bookmark** saves the post in a private list. Click **Saved** to see it. Saved posts stay there when you no longer follow the site, but disappear if the author withdraws them.
- **The square with an arrow** opens the original.

### Find blygs

On your reading page, open **Follow**. Under **Find blygs** are the blygs that are listed on [blygger.com](https://blygger.com/). Those that were added last come first; click **Most active first** to change that. Click a name to look at a blyg, and **Follow** beside it to follow it.

### Stop following

On your reading page, open **Follow**. Under **You follow**, click **Following** beside the name of the site. Click again to follow it after all. Its posts leave your reading page, except those that you saved.

### Prepare your reading page

You do this once.

**Switch it on.**
{:#switch-the-reading-page-on}

1. In the repository with your posts, open the file `settings.json` and click the pencil. After the first `{`, add this line, with your name on GitHub and the name of that repository:

   ```json
   "reading_page": "you/my-blyg",
   ```

2. Click **Commit changes**, and once more in the window that opens. After a few minutes, the page is on your blyg at `/read/`, such as `https://you.github.io/blyg/read/`. Your blyg has no link to it, so keep a bookmark.

**Open it with a key.** The page needs a key to your private repository. You do this once in each browser.

1. Open the page, and click **Open GitHub's form for a new key**. Go through the form:

   | Field | What to enter |
   |---|---|
   | Name, description, owner and expiration | Leave them. They are filled in already. |
   | **Repository access** | Choose **Only select repositories**, and then the repository with your posts |
   | **Permissions** | Leave them. The right ones are chosen already. |

2. Click **Generate token**. If GitHub shows what you chose and asks again, click **Generate token** once more.
3. Copy the key, paste it on the reading page, and click **Open**.

The page itself is public, but it is empty without the key. With the key, one can read everything in your repository, drafts too, so don't use it on a computer that is not yours. The key works for a year at most. Then you make a new one.

**Put Follow where you need it.**

- **On a computer:** on the reading page, open the part **Follow**, and drag the button **Follow** with the dashed border to your bookmarks bar. If you don't see the bar, press **Ctrl+Shift+B**, or **Cmd+Shift+B** on a Mac.
- **On an Android phone:** open the reading page in Chrome, and choose **Add to home screen** and **Install** in its menu. From then on, blygoth is among the choices of **Share**.

### Answer any page

You read something on the web and want to answer it with a thread:

1. Copy the address of the page.
2. Start a thread, [on GitHub](github.md#start-a-thread) or [in Obsidian](obsidian.md#start-a-thread).
3. Add a line with the address to its settings:

   ```markdown
   answers: https://example.com/an-article
   ```

## Responses to you

When somebody quotes or answers a post of yours on another blyg, blygoth finds it. It looks in the blygs you follow and in those listed on [blygger.com](https://blygger.com/). There is no server that waits for messages, so it can take a few hours.

### How you hear of it

Blygoth opens an *issue* in the repository with your posts. An issue is GitHub's word for a message with a place for comments. GitHub then tells you by e-mail or on your phone, as you have set it there. Close the issue when you have seen it.

You also hear of plain links to your posts in this way.

### Show responses to your readers

Add this line to the file `settings.json` ([how to change it](settings.md#change-a-setting)):

```json
"responses": true,
```

From then on, each post shows who quoted it, answered it or built on it:

<figure class="example">
<figcaption>Under the opening of <a href="https://velitchkov.eu/blyg/t/3qpdqm2hqd17tb15y444tqrnr2/#first-quoted">Building blygoth</a> on Ivo's Blyg</figcaption>
<p>The bigger risk is someone getting into my GitHub account or the keys stored there, and Cloudflare wouldn't prevent that.</p>
<p class="provenance"><a href="https://venkateshrao.com/blyg/t/55e4jy3qpwqjknsq4gn5wyx1bn/">Quoted</a> by <a href="https://venkateshrao.com/blyg/">Venkatesh Rao</a> · 26 Dec 2026, 19:51 CET</p>
</figure>

On the front page, a post says how often this happened:

<figure class="example">
<figcaption>On the front page of <a href="https://velitchkov.eu/blyg/">Ivo's Blyg</a></figcaption>
<p class="timestamps"><a href="https://velitchkov.eu/blyg/t/3qpdqm2hqd17tb15y444tqrnr2/">3 notes</a> · <a href="https://velitchkov.eu/blyg/t/3qpdqm2hqd17tb15y444tqrnr2/#first-quoted">quoted twice</a><br>Latest added 27 Dec 2026, 14:34 CET</p>
</figure>

Your blyg shows only who responded and where, not their words. Plain links are not shown.

### Hide a response

1. In the repository with your posts, click the tab **Issues** at the top. If you closed the issue of this response, click **Closed** above the list.
2. Open the issue.
3. In the column on the right, click **Labels**. On a phone it is below the text.
4. Type `hide` and choose it. If GitHub doesn't know the label yet, it offers to create it.

The response disappears from your blyg after a few minutes. Take the label off, and it comes back.

### Hear of responses from other sites

Blygoth finds responses only where it looks. Other sites can send a message instead, called a *Webmention*, and [webmention.io](https://webmention.io/) can receive these messages for you. It is a free service. You can skip this: without it, you miss only responses from sites that are neither followed by you nor listed on blygger.com.

This has been tried only on samples so far.

**Show that your site is yours.** Webmention.io has no passwords. It compares your homepage with your GitHub profile, and each has to have a link to the other.

1. Add a link to your profile on your homepage, with your name on GitHub. The homepage is the page at the start of your address, such as `https://you.github.io/`. If you made it in the [setup](setup.md#1-prepare-the-website), it is the file `README.md` in the repository `you.github.io`:

   ```html
   <a href="https://github.com/you" rel="me">GitHub</a>
   ```

2. Open [your profile settings on GitHub](https://github.com/settings/profile). Enter the address of your homepage in the field **URL**, leave the other fields as they are, and click **Update profile**.

**Get the key.**

1. Open [webmention.io](https://webmention.io/). Enter the address of your homepage in the only field, and click **Sign in**. Choose GitHub if you are asked how to sign in.
2. Open the settings of webmention.io, and copy the long word under **API Key**.

**Save it on GitHub.**

1. Open the repository with your posts. Click **Settings**, the last tab in the row at the top, then **Secrets and variables** in the column on the left, and then **Actions** below it.
2. On the tab **Secrets**, click **New repository secret**.
3. In the field **Name**, enter `WEBMENTION_IO_TOKEN`. In the field **Secret**, paste the key.
4. Click **Add secret**.

**Tell other sites where to send their messages.** Add this line to the file `settings.json` ([how to change it](settings.md#change-a-setting)), with the start of your own address in the middle:

```json
"webmention": "https://webmention.io/you.github.io/webmention",
```

Blygoth collects the messages at its regular check, and opens an issue for each response that it can confirm.

### When you respond to others

You don't have to do anything. When you publish a post that quotes, answers or links to another blyg, blygoth tells that blyg, if it can receive such messages.
