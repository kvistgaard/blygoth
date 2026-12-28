# Responses to you

When somebody quotes or answers a post of yours on another blyg, blygoth finds it. It looks in the blygs you follow and in those listed on [blygger.com](https://blygger.com/). There is no server that waits for messages, so it can take a few hours.

## How you hear of it

Blygoth opens an *issue* in the repository with your posts. An issue is GitHub's word for a message with a place for comments. GitHub then tells you by e-mail or on your phone, as you have set it there. Close the issue when you have seen it.

You also hear of plain links to your posts in this way.

## Show responses to your readers

Add this line to the file `settings.json` ([how to change it](blyg-settings.md#change-a-setting)):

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

## Hide a response

1. In the repository with your posts, click the tab **Issues** at the top. If you closed the issue of this response, click **Closed** above the list.
2. Open the issue.
3. In the column on the right, click **Labels**. On a phone it is below the text.
4. Type `hide` and choose it. If GitHub doesn't know the label yet, it offers to create it.

The response disappears from your blyg after a few minutes. Take the label off, and it comes back.

## Hear of responses from other sites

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

**Tell other sites where to send their messages.** Add this line to the file `settings.json` ([how to change it](blyg-settings.md#change-a-setting)), with the start of your own address in the middle:

```json
"webmention": "https://webmention.io/you.github.io/webmention",
```

Blygoth collects the messages at its regular check, and opens an issue for each response that it can confirm.

## When you respond to others

You don't have to do anything. When you publish a post that quotes, answers or links to another blyg, blygoth tells that blyg, if it can receive such messages.
