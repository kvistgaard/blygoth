# Pictures

In Obsidian, you can [drag a picture into the text](obsidian.md#add-a-picture). Everywhere else:

1. Put the file into the folder `pictures`.
2. In your post, write what it shows and the name of the file:

   ```markdown
   ![A path through the woods](../pictures/woods.jpg)
   ```

The words in the square brackets are for people who can't see the picture. They also go to the social networks. If you leave them out, the post is published, and the run under **Actions** reminds you.

## What you should know

- Blygoth takes JPEG, PNG, GIF and WebP files. Photos from some phones are HEIC files, so save those as JPEG first.
- In this way of writing, capital letters count: `Woods.JPG` and `woods.jpg` are two different names.
- Photos often remember where they were taken. Blygoth removes this and other private data from the picture before it publishes it. The file in your private repository stays as it is.
- If you add a picture on GitHub, use **Upload a picture**, and don't paste it into the editor.
- A drawing or a diagram can [fit both the light and the dark theme](#drawings-in-light-and-dark).
- Pictures go along to the networks, as many as each network allows. On Bluesky it is at most four, each up to 1 MB.

## Drawings in light and dark

Readers see your blyg in light or in dark, as their device is set or as they choose with the small icon at the top right. A drawing on white paper would be a bright box on a dark page. Blygoth prevents that: you make one drawing, in dark ink on white, and it fits both.

This is the same file, shown twice:

<div class="beside">
<figure class="example theme-light">
<figcaption>In the light theme</figcaption>
<img src="assets/pictures/cross-posting-ink.png" alt="The diagram of how copies are sent, in dark ink on the cream colour of the page">
</figure>
<figure class="example theme-dark">
<figcaption>In the dark theme</figcaption>
<img src="assets/pictures/cross-posting-ink.png" alt="The same diagram, in light ink on the dark page">
</figure>
</div>

In the light theme, the white paper takes the cream colour of the page. In the dark theme, the ink is light, and the paper is as dark as the page. In neither is there a box around the drawing.

Social networks get your file as it is, dark on white, and there it stays a white box in the dark. This is one of the benefits of having a blyg: on your own pages you decide how your work is shown.

### How to make such a drawing

Blygoth does this with a PNG file that has only shades of grey, at most 16 of them, and no transparent parts. Few drawing programs save such a file by themselves, but one command makes it from any picture:

1. Draw with any program, in dark lines on a white or transparent background. Colours become grey, so don't let the meaning depend on them.
2. Save the drawing as a PNG file, such as `drawing.png`.
3. Install [ImageMagick](https://imagemagick.org/download/), a free program that changes pictures. You do this once. On Windows, open the program Terminal and enter `winget install ImageMagick.Q16-HDRI`. On a Mac with [Homebrew](https://brew.sh/), enter `brew install imagemagick`.
4. Open a terminal in the folder with the drawing. On Windows, click with the right mouse button in the folder and choose **Open in Terminal**. On a Mac, click the folder with the right mouse button and choose **Services → New Terminal at Folder**.
5. Enter this line, with the name of your file in place of `drawing.png`, and a new name at the end:

   ```bash
   magick drawing.png -background white -flatten -colorspace gray -depth 4 grey.png
   ```

6. Use the new file, `grey.png`, in your post like any other picture.

If the computer answers that it doesn't know `magick`, close the terminal and open it again. Some versions of Linux have an older ImageMagick, where the first word is `convert`.

To see whether it worked, open the post on your blyg and change the theme with the icon at the top right. If the drawing stays a white box, the post still has the old file.

Don't do this with photos. They would lose their colours, and in the dark theme they would look like a negative.

### How it works

You don't need to know this to use it.

- **Blygoth recognises the drawing.** When it publishes a PNG file, it looks at how the file is stored: greyscale, with 4 bits or fewer for each point, which gives 16 shades at most. Photos are practically never stored like that. It ends the address of such a picture with `-ink.png`.
- **The style sheet does the rest.** It finds pictures with that ending and leaves all others alone:

  - In the light theme, `mix-blend-mode: multiply` lets the colour of the page show through the white paper.
  - In the dark theme, `filter: invert(1)` makes black and white change places, and `brightness(.92)` dims the light ink a little, so that it doesn't glare. Then `mix-blend-mode: screen` lets the paper, now black, disappear into the dark page.

Your file is not changed. This is also why it works only on pages with the style sheet of blygoth.
