# On your phone

**On this page**

- toc
{:toc}

You can write on your [reading page](reading.md#prepare-your-reading-page), on a phone or a computer. Once for each phone or computer, you approve it with your fingerprint or your screen lock. So somebody who gets hold of the key of your reading page still can't publish in your name.

This is new. It has been tested in a browser on a computer, but not yet on a real phone.

## Put it on your home screen

Open your reading page on your phone, and then:

- **In Chrome:** choose **Add to home screen** in the menu, and then **Install**.
- **In Vivaldi:** choose **Add Page To** in the menu, then **Home screen**, and then **Install**.

Blygoth then opens like any other app.

## Write a post

1. Open your reading page, and tap the button with the pen. On a computer it says **Write**.
2. Above the text, choose what it is: a note on its own, a thread, or a note in one of your threads.
3. Write your text. What you write stays in this browser until you send it, so you can stop and go on later.
4. On a phone, tap **Next**. On a computer, everything is beside the text.
5. Under **Also post to**, tap the networks that get it too.
6. Tap **Publish**, or **Save draft** to finish it later.
7. The first time, approve this phone or computer with your fingerprint. It asks again after three months.

The top of the page says when your post is saved, and when it is online. This takes a few minutes, and you can close the page.

### Three views

| View | What you see |
|---|---|
| **Live** | The text as it will look, while you write it. The signs of Markdown appear only where the cursor is. |
| **Raw** | The whole file, with the settings at its top. |
| **Preview** | The post as it will be on your blyg. If something is wrong, it says what. |

### Format, link and quote

The buttons above the keyboard work on the words that you have chosen, or on the word at the cursor. Tap **H** again for a smaller heading, and the list again for numbers.

Tap the link button to link to a page or to one of your own posts. Paste the address, or type some words of your post, and tap **Link**. **Quote** puts the whole post into your thread. You can also type `[[` in the text and choose a post. On a computer, press Ctrl+K (on a Mac, ⌘K) instead of the button, and Enter to add the link.

### Add a picture

1. Tap the picture button, and then **Choose a picture**.
2. Write what the picture shows, for people who can't see it.
3. Tap **Put it in**.

On a computer, you can also paste a picture into the text, or drop it there.

The page makes a large photo smaller, and leaves out where it was taken. Each picture takes up to four minutes of the [time that GitHub gives you](https://docs.github.com/en/billing/concepts/product-billing/github-actions) each month.

### Choose what each network gets

You see the networks that you have [connected](networks.md). The numbers say how much of each network's room your text takes. Below the name of a network that you chose, choose [what it gets](copies.md): what fits and the link, all of it in a thread, only the title and the link, or all of it without the link. In the text, ✂ shows where it is cut.

## Change a post

1. Tap the name of your blyg. Your drafts come first, and then what is online.
2. Choose the post, and change it.
3. Tap **Next**, then **Publish the change**.

Under **Hoppers, pin and more**, you can say what changed, pin the version, put the post into a [hopper](notes-and-threads.md#hoppers), or [withdraw it](change.md).

If you changed the post somewhere else in the meantime, the page says so and asks which text you want to keep.

## Respond to a post, or quote it

- **Respond:** under a post in your reader, tap the arrow. A new text opens with the post quoted, and you add your words below it. Your post says that it responds to the other one.
- **Quote:** tap the quotation marks, and choose a new thread or one of your own. The quote goes to its end.

To quote only some words, select them first. Then tap one of the two icons.

A post from an RSS feed can't be quoted, so there you can only respond, with a link to it.

## Prepare it

You do this once. You need a [reading page](reading.md#prepare-your-reading-page) first.

1. On your phone, open your reading page and tap the button with the pen.
2. Tap **Make the passkey**, and give your fingerprint. A *passkey* is a key that your phone keeps and uses only after your fingerprint or screen lock. With it, you approve each phone or computer on which you write.
3. A line appears that begins with `"writing_key"`. Tap **Copy**.
4. Tap **Open settings.json on GitHub**. Sign in to GitHub if it asks.
5. Put the cursor after the first `{`, start a new line and paste. Leave the comma at the end.
6. Tap **Commit changes**, and once more in the window that opens.
7. Go back to your reading page, and tap **I have saved it**.

The line is not a secret: with it, blygoth can check your approval, but nobody can give one.

Your repository also needs the file `write.yml`. If you made the repository before January 2027, copy the file from [the template](https://github.com/kvistgaard/blygoth/blob/main/setup/blygoth-data/.github/workflows/write.yml) into the folder `.github/workflows` of your repository.

### On a computer too

Open your reading page in the browser of the computer, with [a key of its own](reading.md#prepare-your-reading-page). If the browser doesn't have the passkey, it usually shows a QR code. Scan it with your phone, and approve the computer there. You do this once, and then you can write without the phone.

If the phone says that it has no passkey, or the computer shows no QR code, approve the computer without it:

1. Close the window that asks for the passkey. On the page, click **Approve it without the passkey**.
2. Click **Copy**, and then **Open settings.json on GitHub**.
3. Click into the text, select all of it with Ctrl+A (on a Mac, ⌘A), and paste. What you paste is your settings as they were, with the computer added.
4. Click **Commit changes**, and once more in the window that opens.
5. Go back to your reading page, click **I have saved it**, and publish your post.

### If you lose a phone or a computer

1. [Delete the key of its reading page](https://github.com/settings/personal-access-tokens) on GitHub. From then on, nothing can be sent from that phone. If each phone and computer has a key of its own, the others still work.
2. In `settings.json`, delete the line with `"writing_key"`. This ends the approval of all your phones and computers.
3. On your new phone, prepare the page again. Your computer asks once more to be approved.
