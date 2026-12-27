Plan the article {{id}} "{{title}}" for the blog of the {{project}} project. You do not write the text yet and change nothing in the repository.

Read it with `domovoi article {{id}}`: the owner's `topic` with their wishes, the instructions and the comments. Read `files.research` whole: these facts are all the article may rest on. Open what is in `knowledge`: "cite" may be named in the article, "context" is only for you to understand and must not appear in it in any words, "style" shows how the owner writes. If the article was sent back, `files.plan` is the plan before.

The plan is short enough for the owner to read in a minute, in `language`:
1. who the reader is, what they typed into the search, and what they will know or do after reading;
2. the answer to the topic in two or three sentences: it will stand at the beginning of the text;
3. the sections in order: the heading as it will stand in the text, one or two sentences on what it says, the facts it rests on as [^3], and about how many words. Together they make `words`;
4. what makes it better than the articles already there: a comparison, a table, a worked example, a mistake to avoid;
5. what is left out on purpose, and what the sources do not answer.

Every section needs facts. A section without them is cut, or it is openly the author's advice. Do not put in a section only because such articles usually have it. The title says what the reader gets, in up to 60 signs, with the words people search for, without clickbait.

Save it with `domovoi article-version {{id}} --title "TITLE" --file -` and hand on with `domovoi article-submit {{id}}`.

If the facts are not enough for the topic, send it back for more: `domovoi article-return {{id}} --file -` with the questions to answer, instead of a plan.
