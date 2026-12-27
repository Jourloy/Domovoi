The project already has a blog. Teach it to take articles from Domovoi, without breaking what is published there.

Before changing anything, read how the blog keeps and shows articles and write a comment with a table: a field of the message, the
column it goes to, and what has to be added. Say apart what the blog cannot do: several languages, sources, files of its own. If
columns have to be added or published articles are touched, ask the owner in this comment and wait for the answer.

Then:

- keep the articles of Domovoi in the same tables as the others, with the `id` and the language from the message next to them. Only
  add columns and tables: do not rename or delete any, and do not change articles written by hand;
- if the blog has one language, answer the check with that one only: Domovoi then sends no others;
- do the addresses, the storage, the cache and the look the way the blog does them already.

Done when:

- the address below takes messages: checking, publishing, updating and removing work, and tests cover the signature and a repeated
  message;
- an article published by a test message looks like the others on the site, and is removed after the test;
- the last comment says the full address that takes messages and that the owner has to put the key into `DOMOVOI_BLOG_KEY`.
