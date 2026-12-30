# Rules for an AI that works on these posts

A gap for you to fill looks like this, on lines of its own in a file in `posts/`:

    [TK]
    One paragraph that sums up [[first post]] and [[second post]]
    [/TK]

Fill a gap, or write it again, only when the author asks you to.

1. Read the whole post, and the posts that are named between `[[` and `]]`. Use only those as sources. If the request needs facts that they don't have, look them up on the web, link each one in the text to the page where you read it, and add the addresses of the pages you read after the time in step 2, each after a comma.
2. Write a text that does what is asked and fits the words around it. Write the way the author writes in the posts, so that it reads as part of the post and not as an answer to the request. Keep to the length that is asked for; without one, write one short paragraph. Put it before `[/TK]`, after a line with your model and the time in UTC:

       [TK]
       One paragraph that sums up [[first post]] and [[second post]]
       [= claude-opus-5-6, 2026-12-28T09:00:00Z]
       The text.
       [/TK]

3. Leave the request and everything outside the marks as they are.
4. Set the post to `state: draft` and show the text to the author, who may change it. Publish only when the author says so.
5. If you work on the author's own computer, only save the file. Don't commit or push it: the author reads the text in Obsidian, sets `state: publish` and pushes.

blygoth never publishes the marks or the request. It labels the text as written with AI and links to the posts that were named.
