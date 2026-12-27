## Messages from Domovoi

Domovoi sends articles as `POST` requests with JSON to one address of the blog, for example `https://example.com/api/domovoi`.
The address answers over `https://` without redirects and does not need a sign-in: every message is signed instead.

### Signature

The key is in the environment variable `DOMOVOI_BLOG_KEY` and looks like `whsec_…`. The owner puts it there: do not ask for it,
write it to files or log it. The headers follow [Standard Webhooks](https://www.standardwebhooks.com), so a ready library will do:

- `webhook-id` — the id of the message, the same when it is sent again;
- `webhook-timestamp` — seconds since 1970; refuse messages more than 5 minutes away from now;
- `webhook-signature` — `v1,` and the base64 of HMAC-SHA256 of `{webhook-id}.{webhook-timestamp}.{body}`. The key of the HMAC is
  what comes after `whsec_`, decoded from base64. Take the body as it came, before parsing, and compare in constant time.

Answer `401` to a message with a wrong signature or time and change nothing.

### Check

`{"type": "check"}` — answer `{"languages": ["en", "ru"]}`: the languages the blog has, as two letters.

### Publishing

`{"type": "article.publish", "article": {…}}` is one article in one language. The same message creates an article and updates it:
an article is known by `id` and `language` together, never by the address or the title.

| Field | What it is |
| --- | --- |
| `id` | A UUID, the same for all languages of an article |
| `language`, `originalLanguage` | Two letters, `en` |
| `slug` | The last part of the address, in this language |
| `title`, `description` | The heading, and the text for search engines |
| `tags` | A list of words in this language |
| `minutes` | How long it takes to read |
| `body` | Markdown (GFM). Headings begin with `##`: the title is not in it. Files are written as `attachment:<id>` |
| `cover` | `null` or a file with `alt` and `credit`: `null`, or whose picture it is, `{"title", "author", "license", "licenseUrl", "url"}` |
| `files` | The files the body shows: `{"id", "name", "contentType", "size", "url"}` |
| `sources` | `{"title", "url", "published"}` in the order the body numbers them. Empty when the owner does not show them: no heading and no list then |
| `publishedAt`, `updatedAt` | ISO 8601 |

What to do with it:

1. Copy the cover and the files to the storage of the blog. Their links work for a few hours only and must not get to the page.
   A file with an `id` that has been copied already is not copied again. Take only the types the blog can show.
2. Put the addresses of the copies into the body in place of `attachment:<id>`.
3. Save the article. If `slug` has changed, keep the old one and redirect it to the new one with `301`. If another article of the
   same language has this `slug`, answer `409`.
4. Refresh what is cached: the page, its other languages, the list, the sitemap and the feed.
5. If the cover has a `credit`, show it next to the cover: the title as a link to `url`, the author, the license as a link to
   `licenseUrl`, which may be empty. The licenses require it. Under pictures in the body it is there already.
6. Answer `{"url": "https://example.com/en/blog/how-to-choose-a-chair"}`: the full address of the page.

`body` is text from outside. Turn it into HTML with raw HTML switched off, and let links be only `http`, `https` and `mailto`.

### Removing

`{"type": "article.remove", "article": {"id": "…", "language": "en"}}` takes the article in this language off the site. Its address
answers `410` from then on. Answer `{}`, also when there is no such article.

### Mistakes

Any other answer than `2xx` with a JSON object is a failure. Domovoi shows the owner `message` from `{"message": "…"}`. After `5xx`,
`408`, `429` and silence it sends the message again: in 1, 5, 30, 120 and 720 minutes. After other codes it waits for the owner.
There are 90 seconds for an answer.

### The page of an article

Domovoi opens the page after publishing and looks for this:

- it answers `200` and is not closed by `noindex`;
- `<title>`, `<meta name="description">` and `<link rel="canonical">` with its own full address;
- `<link rel="alternate" hreflang="…">` for every published language of the article, itself included;
- JSON-LD of the type `BlogPosting` with the title, the dates, the picture and the author;
- the address is in `/sitemap.xml`.

All of that must be in the HTML the server gives, not added by a script in the browser.
