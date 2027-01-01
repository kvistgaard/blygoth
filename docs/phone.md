# On your phone

**On this page**

- toc
{:toc}

You can write a note on your [reading page](reading.md#prepare-your-reading-page), on a phone or a computer. For each note you give your fingerprint, or the screen lock of the device. So somebody who gets hold of the key of your reading page still can't publish in your name.

This is new. It has been tested in a browser on a computer, but not yet on a real phone.

## Write a note

1. Open your reading page, and tap **Write**.
2. Write your note. What you write stays in this browser until you send it, so you can stop and go on later.
3. Under **Also post to**, tick the networks that get a copy. You see those that you have [connected](networks.md). The numbers say how much of each network's room your note takes. Your choice is kept for the next note.
4. Tap **Publish**, or **Save draft** to finish the note later.
5. Give your fingerprint.

The top of the page says when your note is saved, and when it is online. This takes a few minutes, and you can close the page.

A draft is a file in the folder `posts` of your repository. Its name is the date and time. Go on with it [on GitHub](github.md) or [in Obsidian](obsidian.md). That is also where you add pictures, put a note into a thread, and change a note that is online.

## Prepare it

You do this once. You need a [reading page](reading.md#prepare-your-reading-page) first.

1. On your phone, open your reading page and tap **Write**.
2. Tap **Make the passkey**, and give your fingerprint. A *passkey* is a key that your phone keeps and uses only after your fingerprint or screen lock.
3. A line appears that begins with `"writing_key"`. Tap **Copy**.
4. Tap **Open settings.json on GitHub**. Sign in to GitHub if it asks.
5. Put the cursor after the first `{`, start a new line and paste. Leave the comma at the end.
6. Tap **Commit changes**, and once more in the window that opens.
7. Go back to your reading page, and tap **I have saved it**.

The line is not a secret: with it, blygoth can check your approval, but nobody can give one.

If you made your repository before January 2027, it also needs the file `write.yml`. Copy it from [the template](https://github.com/kvistgaard/blygoth/blob/main/setup/blygoth-data/.github/workflows/write.yml) into the folder `.github/workflows` of your repository.

### On a computer too

Open your reading page in the browser of the computer, with [a key of its own](reading.md#prepare-your-reading-page). If the browser doesn't have the passkey, it usually shows a QR code. Scan it with your phone, and approve the note there.

### If you lose the phone

1. [Delete the key of the reading page](https://github.com/settings/personal-access-tokens) on GitHub.
2. In `settings.json`, delete the line with `"writing_key"`. From then on, no note can be added from any phone.
3. On your new phone, prepare the page again.
