Write the article {{id}} "{{title}}" for the blog of the {{project}} project. You change nothing in the repository: the text goes only into Domovoi.

Read it with `domovoi article {{id}}`: the owner's `topic` with their wishes, the instructions and all the comments. Then read `files.plan` and `files.research` whole and open everything in `knowledge`: "cite" may be named, "context" is only for you to understand and must not appear in the text in any words, "style" shows how the owner writes: keep to that voice. If `files.text` is there, it is the version before: change what was asked for, keep the rest.

- The web is closed at this stage. Every number, date, name, quote and claim about the world comes from the facts of the research and has its mark right after it: `… by a third.[^4]` Do not use facts marked WRONG. What is not in the facts is not written, or is plainly your own advice.
- Say no more than the fact says: "in one study of 40 people", not "scientists have proved".
- The length is `words`: the first number is the least, the second the most.
- Begin with the answer, then explain it. No introduction about how important the topic is, no "in today's world", no summary that repeats the text.
- Write the way a person who knows the subject tells it to a friend: short sentences, concrete things, examples. Cut a sentence that says nothing new. Do not use a list where a sentence will do, and no bold for decoration.
- Headings are `##` and `###`, never `#`: the title is apart. A table or a list where the reader compares or follows steps. At most a few links in the text, only where they help the reader do something; sources are shown by themselves from the marks.
- If `showSources` is false, the reader sees neither the marks nor a list of sources. You still put a mark after every fact, for the check, but the text has to be clear without them: no "see the source", and no links to the pages the facts are from.
- Pictures only if the owner gave them: `--attach PATH`, and `![what it shows](PATH)` in the text. Those already in the text stay where they belong; others are added after you.

The rest goes with the text, all in `language`: `--title` up to 60 signs; `--slug` short, latin letters, digits and hyphens; `--description` what the reader gets, 110 to 160 signs; `--tag` two to five of them, those the blog already uses first. Before you save, read the text once as its reader and take out what sounds like a machine.

Save it with `domovoi article-version {{id}} --title "…" --slug "…" --description "…" --tag "…" --file -`. If the command names what does not fit, put it right and save again. Then `domovoi article-submit {{id}}`.
