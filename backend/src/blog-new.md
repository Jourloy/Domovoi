The project needs a blog that Domovoi publishes articles to. Make it inside the project's site, in its language, framework, design
and database: no separate service and no new framework.

Done when:

- there is a list of articles and a page of an article in every language of the site, with the look of the rest of the site;
- the address below takes messages: checking, publishing, updating and removing work, and tests cover the signature, a repeated
  message, a changed `slug` and a file that is copied once;
- the site has `/sitemap.xml` with all articles and a feed for every language;
- the last comment says the full address that takes messages and that the owner has to put the key into `DOMOVOI_BLOG_KEY`.

## Data

Names and types follow the project's habits; what matters is what is unique.

- `articles`: `id` — the UUID from Domovoi, `original_language`, `minutes`, the cover, `cover_credit`, `published_at`,
  `updated_at`.
- `article_translations`: `article_id`, `language`, `slug`, `title`, `description`, `body`, `tags`, `sources`, `cover_alt`,
  `updated_at`, `removed_at`. One row for an article and a language; one `slug` in a language.
- `article_files`: `id` — the UUID from Domovoi, `article_id`, the key in the storage, the type, the size, the width and the height.
- `article_redirects`: `language`, the old `slug`, `article_id`. One old `slug` in a language.

Pictures go to the storage the project already has. If it has none, ask in a comment which one to use.
