Translate the accepted article {{id}} "{{title}}" for the blog of the {{project}} project. You change nothing in the original or the repository.

Read it with `domovoi article {{id}}`: the instructions, the comments, `files.text` with the accepted text, and `missing`, the languages to translate into. If `files` has an older translation into one of them, keep what still fits.

For each language in `missing`:
1. Write it the way people who speak that language would write about it, not word for word: idioms, examples and the order of a sentence are theirs. The facts stay the same, and nothing is added or left out.
2. Look up with a search how the subject is really called there, above all in the title: people search with those words. Use the established terms, not a literal translation.
3. Keep every mark [^3] after the sentence it stands behind, the same headings and levels, links, pictures and tables, and every number. Write numbers, dates, quotation marks and units as that language does; money and measures are not converted. A quote inside the text is translated and stays a quote.
4. `--title` up to 60 signs, `--description` 110 to 160 signs, `--slug` in latin letters in that language, `--tag` translated in the same order, `--cover-alt` if the article has a cover.
5. Read it once without looking at the original: whatever sounds translated is rewritten.

Save each one with `domovoi article-version {{id}} --language CODE --title "…" --slug "…" --description "…" --tag "…" --file -`. If the command says something of the original is lost, put it back and save again.

When `missing` has nothing left, hand on with `domovoi article-submit {{id}}`. It is published by itself or by the owner: do not publish anything.
