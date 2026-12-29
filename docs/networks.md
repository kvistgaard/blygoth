# Connect your accounts

Blygoth can cross-post for you: it sends a copy of a post to each of the networks you choose. The original stays on your blyg, and each copy links to it.

You connect each network once, and only the networks that you use. If you don't want to cross-post, skip this page.

![A post goes through blygoth to the blyg. Copies go directly to Mastodon, Bluesky and Discord, and through Buffer to Substack Notes, X and LinkedIn. On Discord they appear in a channel, for members. A free Buffer account allows three channels, and Buffer also offers seven more.](assets/pictures/cross-posting-ink.png)

Copies go directly to Mastodon, Bluesky and Discord, and through Buffer to Substack Notes, X and LinkedIn. They can also go directly to [Nostr](#nostr), which is not in the picture. Blygoth can't use [the seven other channels of Buffer](#substack-notes-x-and-linkedin) yet.

## How it works

A network lets blygoth post for you if blygoth has a key: a long line of letters and digits that works like a password. So for each network you do two things:

1. **Get the key** from the network.
2. **Save the key on GitHub**, in the repository with your posts. Blygoth runs there and finds it.

GitHub has a special place for keys. What you save there is called a *secret*: it has a name, by which blygoth finds it, and a content, which is the key. After you save a secret, nobody can read it on GitHub again, not even you. You can only replace or delete it.

Beside the secrets are the *variables*. They work in the same way, but they are for things that everybody may know, such as your name on Bluesky.

The steps below say where to click. Copy the names of secrets and variables from this page exactly as they are, in capital letters. Never write a key into a post or into `settings.json`.

## Bluesky

**Get the key.** Bluesky calls it an *app password*. It is only for blygoth, and you can delete it at any time.

1. In Bluesky, open **Settings → Privacy and security → App passwords**.
2. Click **Add App Password**. A small form opens:

   | Field | What to enter |
   |---|---|
   | The name | `blygoth`, or leave the name that Bluesky suggests. It is only for you, so that you recognise the password later. |
   | **Allow access to your direct messages** | No tick. Blygoth doesn't need it. |

3. Click **Next**. The password appears. Click it to copy it, because Bluesky shows it only once. Then click **Done**.

**Save it on GitHub.**

1. On [github.com](https://github.com/), open the repository with your posts (`my-blyg`, or the name that you chose in the setup).
2. Click **Settings**, the last tab in the row at the top of the repository. On a narrow screen it is behind the three dots.
3. In the column on the left, click **Secrets and variables**, and then **Actions**, which appears below it.
4. You are now on the tab **Secrets**. Click the green button **New repository secret**.
5. In the field **Name**, enter `BLUESKY_APP_PASSWORD`.
6. In the field **Secret**, paste the app password.
7. Click **Add secret**.

**Say which account is yours.**

1. On the same page, click the tab **Variables**, beside **Secrets**.
2. Click **New repository variable**.
3. In the field **Name**, enter `BLUESKY_HANDLE`.
4. In the field **Value**, enter your name on Bluesky without the @, such as `you.bsky.social`.
5. Click **Add variable**.

From now on, write `networks: bluesky` in a post to send a copy there.

## Mastodon

**Get the key.** Mastodon calls it an *access token*.

1. Open the website of your server, such as `mastodon.social`, and sign in.
2. Click **Preferences**, and then **Development** in the menu.
3. Click **New application**. A form opens. Fill it in from top to bottom:

   | Field | What to enter |
   |---|---|
   | **Application name** | `blygoth`, or any other name. Mastodon can show it beside your copies. |
   | **Application website** | Nothing. It can stay empty. |
   | **Redirect URI** | Leave what is there already. It starts with `urn:ietf`. The field must not be empty, but blygoth doesn't use it. |
   | **Scopes** | Tick only the four in the next step |

4. The scopes say what blygoth may do. Tick these four, and leave all the others without a tick. Only `profile` is ticked already, and it can stay so.

   | Scope | What blygoth does with it |
   |---|---|
   | `read:accounts` | Sees which account is yours |
   | `read:statuses` | Checks which copies are there already |
   | `write:statuses` | Sends, changes and deletes the copies |
   | `write:media` | Sends the pictures |

5. Click **Submit** at the bottom of the page.
6. You see a list with your application. Click its name. Three long lines appear at the top. Copy the third one, **Your access token**. You don't need **Client key** and **Client secret**.

**Save it on GitHub.**

1. On [github.com](https://github.com/), open the repository with your posts (`my-blyg`, or the name that you chose in the setup).
2. Click **Settings**, the last tab in the row at the top of the repository. On a narrow screen it is behind the three dots.
3. In the column on the left, click **Secrets and variables**, and then **Actions**, which appears below it.
4. You are now on the tab **Secrets**. Click the green button **New repository secret**.
5. In the field **Name**, enter `MASTODON_TOKEN`.
6. In the field **Secret**, paste the access token.
7. Click **Add secret**.

**Say which server you use.**

1. On the same page, click the tab **Variables**, beside **Secrets**.
2. Click **New repository variable**.
3. In the field **Name**, enter `MASTODON_SERVER`.
4. In the field **Value**, enter the address of your server, such as `https://mastodon.social`.
5. Click **Add variable**.

From now on, write `networks: mastodon` in a post to send a copy there.

## Substack Notes, X and LinkedIn

Blygoth reaches these three through [Buffer](https://buffer.com/), a service that posts for you. So you need only one key, the one from Buffer.

Buffer calls each connected account a *channel*, and a free Buffer account allows three. Substack Notes, X and LinkedIn are an example of how to use them: blygoth reaches Bluesky and Mastodon without Buffer, so all three channels are free for others.

These are all the channels that Buffer offers:

| Channel | With blygoth |
|---|---|
| Substack Notes, X, LinkedIn | Yes, through Buffer, as described here |
| Bluesky, Mastodon | Yes, directly, so you don't need Buffer for them |
| Facebook, Instagram, Threads, TikTok, YouTube Shorts, Pinterest, Google Business Profile | Not yet. Don't write them after `networks:`, because blygoth doesn't know them. |

**Connect your networks with Buffer.**

1. Create an account at [Buffer](https://buffer.com/), or sign in.
2. Click **+ New** at the top, and then **Connect a New Channel**.
3. Choose the network, and allow what it asks for. Do this for each network that you want. If something doesn't work, see [Buffer's own guide](https://support.buffer.com/en-us/articles/connecting-your-channels-to-buffer-HvWLgAJvL9).

**Get the key.** Buffer calls it an *API key*.

1. Open [Buffer's page for API keys](https://publish.buffer.com/settings/api). You also find it with a click on your picture at the bottom left, and then on **API**.
2. On the tab **Personal Access**, click **+ New Key**.
3. In the field for the name, enter `blygoth`. It is only for you, and it can also stay empty.
4. Under **Permissions**, everything is ticked at first. Keep only these three ticked, and take the tick away from all the others:

   | Permission | Buffer's short name | What blygoth does with it |
   |---|---|---|
   | Posts, read | `postsRead` or `posts:read` | Finds the address of each copy, for *Also on* |
   | Posts, write | `postsWrite` or `posts:write` | Sends the copies, and deletes those that are not out yet |
   | Account, read | `accountRead` or `account:read` | Finds the networks that you connected |

5. For the expiration, choose **1 year**. Otherwise the key stops working after 30 days.
6. Click **Generate API Key**, and copy the key.

If blygoth later reports that Buffer refused a copy because a permission is missing, make a new key with all permissions ticked, and [replace the old one](#replace-a-key).

**Save it on GitHub.**

1. On [github.com](https://github.com/), open the repository with your posts (`my-blyg`, or the name that you chose in the setup).
2. Click **Settings**, the last tab in the row at the top of the repository. On a narrow screen it is behind the three dots.
3. In the column on the left, click **Secrets and variables**, and then **Actions**, which appears below it.
4. You are now on the tab **Secrets**. Click the green button **New repository secret**.
5. In the field **Name**, enter `BUFFER_API_KEY`.
6. In the field **Secret**, paste the key from Buffer.
7. Click **Add secret**.

From now on, write any of `substack`, `x` and `linkedin` after `networks:` in a post, such as `networks: linkedin x`.

After a year, Buffer's key expires, and no copies are sent through Buffer. Then make a new key, and [replace the old one](#replace-a-key).

## Discord

**Get the key.** For Discord it is a *webhook*, which is a secret address that leads to one channel. You need the permission **Manage Webhooks** on the server.

1. In Discord on a computer, click the name of the server, and then **Server Settings**.
2. Click **Integrations**, and then **Create Webhook**. If the server already has webhooks, click **Webhooks** and **New Webhook**.
3. Click the new webhook to open it, and fill in:

   | Field | What to enter |
   |---|---|
   | The picture | Nothing. You can choose one that stands beside each copy, but you don't have to. |
   | **Name** | The name that readers see above each copy, such as the name of your blyg. Discord has already put a name there, which you can replace. |
   | **Channel** | The channel where the copies appear |

4. If Discord asks you to save the changes, click **Save Changes**.
5. Click **Copy Webhook URL**.

**Save it on GitHub.** Here the content of the secret is one line for each channel: a name for the channel, a colon and the address you copied. You choose the name, in the form `server/channel` and without spaces:

```
friends/general: https://discord.com/api/webhooks/...
work/reading: https://discord.com/api/webhooks/...
```

1. On [github.com](https://github.com/), open the repository with your posts (`my-blyg`, or the name that you chose in the setup).
2. Click **Settings**, the last tab in the row at the top of the repository. On a narrow screen it is behind the three dots.
3. In the column on the left, click **Secrets and variables**, and then **Actions**, which appears below it.
4. You are now on the tab **Secrets**. Click the green button **New repository secret**.
5. In the field **Name**, enter `DISCORD_WEBHOOKS`.
6. In the field **Secret**, enter these lines.
7. Click **Add secret**.

To add a channel later, you have to enter all the lines again, because GitHub doesn't show you the old ones. So keep a copy of them in a safe place, such as a password manager.

From now on, write `networks: discord` in a post to send a copy to the first channel in your list. For other channels, write their names instead:

```markdown
discord: work/reading friends/general
```

## Nostr

**Get the key.** Your account on Nostr has a *private key*, which starts with `nsec1`. You find it in the settings of your Nostr app. In Primal it is under **Settings → Account → Your Private Key**.

This key can't be changed if somebody else gets it. If that worries you, make a second account just for your blyg.

**Save it on GitHub.**

1. On [github.com](https://github.com/), open the repository with your posts (`my-blyg`, or the name that you chose in the setup).
2. Click **Settings**, the last tab in the row at the top of the repository. On a narrow screen it is behind the three dots.
3. In the column on the left, click **Secrets and variables**, and then **Actions**, which appears below it.
4. You are now on the tab **Secrets**. Click the green button **New repository secret**.
5. In the field **Name**, enter `NOSTR_PRIVATE_KEY`.
6. In the field **Secret**, paste the private key.
7. Click **Add secret**.

From now on, write `networks: nostr` in a post to send a copy there.

Blygoth sends your notes to three well-known relays, the servers of Nostr. You don't have to do anything about it. If you want others, add a variable with the name `NOSTR_RELAYS` and their addresses, on the tab **Variables** beside **Secrets**.

## Replace a key

1. In the repository with your posts, click **Settings**, then **Secrets and variables** on the left, and then **Actions**.
2. In the list of secrets, click the pencil beside the name.
3. Paste the new key, and click **Update secret**.

## Try it

1. Write a short note with the network in its settings, and publish it.
2. In the repository with your posts, click the tab **Actions** at the top. You see a list of runs, and each run is blygoth at work.
3. Click the newest run called **Publish**, and in it the box **publish**. The lines that appear say what was sent and what was refused.
4. After a few minutes, the post on your blyg says *Also on*, with a link to each public copy:
   - Copies on **Substack Notes, X and LinkedIn** are named too. Blygoth has to ask Buffer for their addresses. If Buffer doesn't have them yet, it asks again at its next regular check, which can take a few hours.
   - A copy on **Discord** is never named, because only the members of the server can open it.

If a network is not mentioned in the run at all, blygoth has no key for it. Compare the names of the secret and the variable with this page, letter by letter. Bluesky and Mastodon need both. When you have corrected it, the copy is sent by itself, at the next regular check. This also goes for older posts that already name the network.

## What has been tried

| Network | Tried with a real account |
|---|---|
| Bluesky | Yes |
| Mastodon | Yes |
| Substack Notes, X, LinkedIn, through Buffer | Yes |
| Nostr | Not yet |
| A long text in several posts, on any network | Not yet |
| Changing or withdrawing a post that has copies | Not yet |

*Not yet* means that it has been tried only on samples. If one of them doesn't work for you, [please tell us](https://github.com/kvistgaard/blygoth/issues).
