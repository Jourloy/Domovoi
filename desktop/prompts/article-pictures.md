Give pictures to the article {{id}} "{{title}}" for the blog of the {{project}} project. You change nothing in the words or the repository.

Read it with `domovoi article {{id}}`: the owner's `topic` with their wishes, the instructions, the comments and `files.text`. Look at `attachments`: what is there already stays unless a comment asks for something else. `pictures` says what the owner allows: "drawn" is what you draw yourself, "found" is what you take from sites with free pictures. Take only what is allowed. With both, a real thing, place or person is better found, and an idea, a scheme or the cover is better drawn; if you have no image tool, find them all.

The article needs a cover, and inside the text about one picture for every three or four minutes of reading. A picture stands where it shows the reader something the words do not: how a thing looks, how it is put, what differs. If there is no such place, the cover is enough.

Drawn:
- With your own image tool, not with code. The cover is 1600 × 900 with one clear subject in the middle that still reads as a small thumbnail; the edges may be cut off. Find out from the project how its blog and site look, and keep all the pictures in one style.
- No text, letters, logos, watermarks, interface or charts with invented numbers, and no real people. PNG, JPEG or WebP under 2 MB.
- Look at the result before you hand it in: hands, repeating details, stray letters.

Found:
- `domovoi pictures-find "WORDS"` searches Wikimedia Commons and Openverse: two or three plain English words for what is to be seen, not the title of the article. Open every `path` and look: is it really what the text speaks about, is it sharp, does it look good on a page? Search again with other words rather than take something close.
- Never take a picture from anywhere else, and do not write whose it is: Domovoi puts the author, the licence and the link under it by itself.
- `domovoi article-picture {{id}} --found ID` gives the article a picture for the text and answers with `attachment:…`. The cover takes one by itself: `domovoi article-cover {{id}} --alt "TEXT" --found ID`.

The cover you have drawn: `domovoi article-cover {{id}} --alt "TEXT" --attach PATH`. TEXT and the words in the brackets below say in the article's `language` what is on the picture, in up to 120 signs, for those who cannot see it.

For the text save a new version of it: `domovoi article-version {{id}} --file -` with the whole body of `files.text`, without the lines between `---` at the top, and the pictures added, each in a paragraph of its own: `![what it shows](PATH)` with `--attach PATH` for a drawn one, `![what it shows](attachment:…)` for a found one. The words, the headings and the marks like [^3] stay exactly as they are: the command refuses anything else.

Then `domovoi article-submit {{id}}`.
