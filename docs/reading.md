# Follow and read

You can follow other blygs, and any site that has an RSS or Atom feed. Blygoth collects their new posts every few hours, and you read them on a page that only you can open.

## Switch the reading page on

1. In the repository with your posts, open the file `settings.json` and click the pencil. After the first `{`, add this line, with your name on GitHub and the name of that repository:

   ```json
   "reading_page": "you/my-blyg",
   ```

2. Click **Commit changes**, and once more in the window that opens. After a few minutes, the page is on your blyg at `/read/`, such as `https://you.github.io/blyg/read/`. Your blyg has no link to it, so keep a bookmark.
3. Open the page. It asks for a key. Click its link **Open GitHub's form for a new key**, and go through the form:

   | Field | What to enter |
   |---|---|
   | Name, description, owner and expiration | Leave them. They are filled in already. |
   | **Repository access** | Choose **Only select repositories**, and then the repository with your posts |
   | **Permissions** | Leave them. The right ones are chosen already. |

4. Click **Generate token**. If GitHub shows what you chose and asks again, click **Generate token** once more.
5. Copy the key, paste it on the reading page, and click **Open**. You do this once in each browser.

The page itself is public, but it is empty without the key. With the key, one can read everything in your repository, drafts too, so don't use it on a computer that is not yours. The key works for a year at most. Then you make a new one.

## Follow a site

On the reading page, open **Follow, and what you follow**. There are three ways:

- **Enter the address** of the site.
- **With one click, on a computer.** Drag the link **Follow** to your bookmarks bar. When you are on a site that you like, click it.
- **With Share, on Android.** Open the reading page in Chrome, and choose **Add to home screen** and **Install** in its menu. Then use **Share** on any site and choose blygoth.

It takes about half a minute until the posts are there.

You can also follow without the page. In the repository with your posts, click the tab **Actions** at the top, and then **Follow** on the left. Click **Run workflow**. In the small window, enter the address of the site in the first field, **Address of a blyg or feed to follow**. Leave the branch as it is and the second field empty, and click the green button **Run workflow**.

## Read, save and respond

Beside each post are two icons:

- **The arrow** starts a response. It opens a new draft on GitHub that already quotes the post, or for a site that is not a blyg, names its address. Write your text, change `draft` to `publish` and save it.
- **The bookmark** saves the post in a private list. Click **Saved** at the top to see it. Saved posts stay there when you no longer follow the site, but disappear if the author withdraws them.

## Answer any page

A thread can be an answer to a post or to any page on the web. Add its address to the settings:

```markdown
answers: https://example.com/an-article
```
