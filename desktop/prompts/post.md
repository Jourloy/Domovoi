Issue {{id}} "{{title}}" of the {{project}} project in Domovoi asks for a post in Telegram. {{started}}Write it and hand it on; Domovoi publishes it from the workspace's bot, so do not post it anywhere yourself.

1. Read the issue and all its comments with `domovoi issue {{id}}`, and the post if it already has one with `domovoi post {{id}}`. If the owner sent the post back, do what their comments since then ask for and leave the rest as it was.
2. Find where it goes with `domovoi telegram-channels`: the channels the issue names, otherwise those of the {{project}} project. Only a channel in state `ok` where the bot can post takes the post. If there is none, ask the owner with `--question` and finish.
3. Write the text in the language of the channel, or of the issue if you cannot tell. It is Telegram HTML, not Markdown: only `<b>`, `<i>`, `<u>`, `<s>`, `<a href="…">`, `<code>`, `<pre>`, `<blockquote>` (`<blockquote expandable>` for a long one), `<tg-spoiler>` and `<tg-emoji emoji-id="…">`, every tag closed. A line break is the character itself, there is no `<br>`. Write `<`, `>` and `&` in the text as `&lt;`, `&gt;` and `&amp;`. It fits 4096 characters, or 1024 when the post has pictures or other files; the characters count without the tags.
4. Pictures, if the post needs them, from one of these sources only:
   - the files already attached to the issue;
   - generated ones: check `domovoi services` and use `gemini-image` or Scenario when it is listed there, estimating with `--preview` first;
   - from the web, only when the issue allows it, and only a picture whose license allows reuse (public domain, CC0, CC BY with the author named, or the source's own permission). Never take an arbitrary picture that someone holds the rights to. Say in a comment on the issue where each one comes from and under what license.
   Look at every picture before you use it. A photo is up to 10 MB, other files up to 50 MB, up to 10 files in an album.
5. Save the post: `domovoi update-post {{id}} --channel CHANNEL --media photo=PATH --attach PATH --file -` with the text on stdin. Add a poll, link buttons, a time with `--publish-at` and the other fields only when the issue asks for them. Read it back with `domovoi post {{id}}` and check the text, the files and the channels.
6. Hand it on with `domovoi post-submit {{id}}`. The owner checks it, or it goes out at its time if agents may publish in this project. Then say in a comment what the post is, where and when it goes out, and move the issue to {{to}}.

If you hit a decision the owner has to make, ask with `domovoi comment {{id}} --question --file -` and finish without handing the post on.
