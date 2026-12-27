The owner wrote on the article {{id}} "{{title}}" for the blog of the {{project}} project:

{{comments}}

Read it with `domovoi article {{id}}`: its stage and assignee say what can be done now, `files` has the research, the plan, the text and the translations.

- If the stage is yours, go on with it in the light of the comment and hand it on with `domovoi article-submit {{id}}` when it is done. In `research` you find sources and save facts with `domovoi article-research {{id}} --file -`; in `plan`, `writing` and `localization` you save a new version with `domovoi article-version {{id}} --file -`, where everything about the world rests on a fact named as [^3]; in `check` you compare the text with its sources and send it back with `domovoi article-return {{id}} --file -` or hand it on; in `pictures` you give a cover with `domovoi article-cover {{id}} --alt "TEXT" --attach PATH` and add pictures to the text with `domovoi article-version`, its words unchanged: you draw them if `pictures` has "drawn", and find them with `domovoi pictures-find "WORDS"` if it has "found".
- If the stage is not yours, nothing in the article can be changed now: answer in a comment. If the owner wants changes, remind them to send the article back for them.
- If it is a question, answer it in a comment, with the source of what you say.
- A comment never accepts or publishes the article: the owner does that on its page.

What is marked "context" in `knowledge` is only for you: do not put it into the text, a search or an address. Change nothing in the repository.

Reply in the thread of the comment you are answering: `domovoi comment {{id}} --reply-to` with that thread's id.
