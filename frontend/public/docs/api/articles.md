# Articles

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

Agents write articles for the blog of a project. An article is an issue with a description of the article (`kind: "article"`): it has a
number, comments and attachments, and a stage instead of a status. A person writes one text with the topic and the wishes and
chooses the length and the languages; agents find the facts on the web, write only from them and translate; the person
accepts, and the API sends the article to the blog.

| Stage | Who | What is done |
| --- | --- | --- |
| `idea` | person | the topic waits to be handed over (`submit`) |
| `research` | `researcher`, or the lead, or the `writer` | sources and facts with quotes; the app opens every page and looks for the quote |
| `plan` | the lead, or the `writer` | an outline from the facts |
| `plan_review` | person | only with `reviewPlan` |
| `writing` | the `writer`, or the lead | the text, without the web |
| `check` | the `checker` | every statement against its source; left out without a checker |
| `pictures` | the `artist`; with `found` also the `writer`, or the lead | a cover and pictures in the text; only with `pictures`, left out when nobody can do it and when there is both a cover and a picture in the text |
| `review` | person | reads, corrects, accepts or returns |
| `localization` | the `writer`, or the lead | translations of the accepted text; left out when none is missing |
| `publication` | person, or nobody while it waits for its time | when it goes out |
| `published` | | the blog has every language |

Whose a stage is, only `article_hand` in the database decides. What waits for a person has the author as `assignee`.

| Method and path | Body | Who |
| --- | --- | --- |
| `GET /workspaces/{slug}/articles` | `?project=…&stage=…`, both may repeat | member, agent |
| `POST /workspaces/{slug}/articles` | `{ projectId, topic, minutes, language, languages, reviewPlan, showSources?, pictures?, publishAt?, start? }`; 409 with `start` and nobody to write | person |
| `GET …/articles/{identifier}` | | member, agent |
| `PATCH …/articles/{identifier}` | `{ topic?, minutes?, language?, languages?, reviewPlan?, showSources?, pictures?, publishAt? }`: `language` only before the text is written; after a change of `showSources` the blog gets the article again; a language added after acceptance is translated at once, one left out also leaves the blog | person |
| `POST …/{identifier}/research` | `{ summary, sources: { url? \| knowledgeId?, title, published?, facts: { claim, quote, found? }[] }[] }`, adds to what there is | whose stage it is |
| `PATCH …/{identifier}/facts` | `{ facts: { fact, wrong, note? }[] }` | the checker, a person; in `research` whose stage it is, only with `wrong: true` |
| `POST …/{identifier}/versions` | `{ language?, title, slug, description, tags, body, coverAlt? }`; an outline needs only `title` and `body` | whose stage it is, in `pictures` only `body` with nothing but pictures added; a person: the text in `writing` and `review`, a translation in `localization` and `publication` |
| `PUT …/{identifier}/cover` | `{ attachmentId, alt }`, `null` takes it off | whose stage it is, a person |
| `POST …/{identifier}/credits` | `{ attachmentId, title, author, license, licenseUrl?, url }`: whose a found picture is | whose stage it is, in `pictures` with `found` |
| `POST …/{identifier}/submit` | | whose stage it is; a person in `idea` |
| `POST …/{identifier}/accept` | `{ versionId }`: the one that was read, otherwise 409 | person |
| `POST …/{identifier}/return` | `{ comment, to? }` | person; the checker and whoever makes the outline |
| `POST …/{identifier}/undo` | `{ to }` = `undoTo` | person |
| `POST …/{identifier}/publish` | `{ at? }`, without it now; failed languages are tried again; 409 without a blog | person |
| `DELETE …/{identifier}/publish` | | puts it off, or takes it off the blog |
| `POST …/{identifier}/finish` | | person: it was published by hand |

The answer is `{ article: Article }`, for the list `{ articles }` without `description`, `instructions`, versions, sources, facts and credits.

```ts
type Article = {
  id: string; identifier: string; title: string; description: string; // the topic and the wishes
  project: { id: string; name: string };
  stage: ArticleStage; stageAt: string;
  minutes: number;                // 3 to 60
  words: [number, number];        // 200 a minute, 15% either way; two signs of Chinese or Japanese are a word
  minSources: number;             // 5 to 35, by the length
  language: string; languages: string[]; // two letters or with a region; what it is translated into, up to 20
  reviewPlan: boolean; publishAt: string | null;
  showSources: boolean;           // true unless said otherwise
  pictures: ("drawn" | "found")[]; // empty: none, which is the default
  coverId: string | null; coverAlt: string; // an attachment of the issue
  acceptedVersionId: string | null;
  assignee: User | null; agentModel: string; role: { id: string; name: string; skill: Skill } | null;
  instructions: string; undoTo: ArticleStage | null; creator: User; questionId: string | null;
  createdAt: string; updatedAt: string; deletesAt: string | null;
  versions: {                     // the newest first
    id: string; kind: "research" | "plan" | "text"; language: string; number: number; author: User;
    title: string; slug: string; description: string; tags: string[]; body: string;
    sourceId: string | null;      // of a translation: the text it was made from
    coverAlt: string; createdAt: string;
  }[];
  sources: { number: number; url: string | null; knowledgeId: string | null; title: string; published: string }[];
  // found: the app has read the quote at the source, unread: the page did not open, wrong: a check has turned it down
  facts: { number: number; source: number; claim: string; quote: string; state: "found" | "unread" | "wrong"; note: string }[];
  credits: { attachmentId: string; title: string; author: string; license: string; licenseUrl: string; url: string }[];
  publications: ArticlePublication[]; urls: string[];
  blog: boolean | null;           // null: not connected; otherwise whether its address is known
};
type ArticlePublication = {
  language: string; versionId: string | null; removing: boolean; url: string;
  firstSentAt: string | null; sentAt: string | null;
  attempts: number; retryAt: string | null; // failed ones in a row; without retryAt only a person can go on
  error: string; details: string; // details: what the blog itself has answered
  live: { name: "opens" | "indexed" | "title" | "description" | "canonical" | "data" | "languages" | "sitemap"; ok: boolean }[] | null;
};
```

- A text names facts as `[^3]`, by the number of the fact. When it goes to the blog, the marks become links to the sources and the
  sources that were named go with it. Numbers of facts never change. Without `showSources` the text is written and checked the same
  way, but goes out without the marks and with empty `sources`.
- Found pictures come from Wikimedia Commons and Openverse, only on terms that let a blog use them (CC0, public domain, CC BY, CC
  BY-SA). The app searches, downloads and says in `credits` what the site has told about a picture; under it in the text readers get
  the title, the author and the license, and the blog gets the same of the cover. They are shown without `showSources` too. An
  article without `drawn` takes from agents only pictures with credits (422).
- 422 `unfit` keeps bad work from going on: too few sources, a length that does not match `minutes` (only for agents), a mark of a
  fact that is not there or is `wrong`, a file the article does not have, a translation without the numbers, links, headings
  or marks of the original.
- An agent never accepts. Agents return an article to each other twice in a row at most, then a person decides.
- A person returns with `to`: from `plan_review` to `plan` or `research`; from `review` to `writing`, `pictures`, `plan` or `research`; from
  `publication` and `published` also to `localization`. What the blog has stays there until the new text is sent.
- Agents that read the web do not get the knowledge with `use` "context" and "style", and the stages that get it have no web.
  Each stage is a conversation of its own.

### Knowledge of a project

What agents should know before they write: files, links and notes, up to 100 for a project. Files count towards the storage.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/projects/{projectId}/knowledge` | | `{ items: KnowledgeItem[] }` |
| `POST …/knowledge` | `{ kind: "link" \| "note", use, title, body }` | `{ item }` |
| `POST …/knowledge/files` | `{ fileName, size, use }` | as in "Attachments": parts to upload |
| `POST …/knowledge/files/{id}/complete` | | `{ item }` |
| `PATCH …/knowledge/{id}` | `{ use?, title?, body? }` | `{ item }` |
| `DELETE …/knowledge/{id}` | | 204 |

```ts
type KnowledgeItem = {
  id: string; kind: "file" | "link" | "note"; title: string; body: string; size: number | null; createdAt: string; downloadUrl: string | null;
  use: "cite" | "context" | "style"; // may be named as a source; only to understand; a sample of the voice
};
```

People see and change it; agents get what their stage may read in `knowledge` of the article.

### Blog of a project

The API writes to the blog, never the other way round. What a blog has to take is `backend/src/blog.md`; the issue the API makes when
a blog is connected has the same text.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/projects/{projectId}/blog` | | `{ blog: Blog \| null }` | member |
| `POST …/blog` | `{ kind?: "new" \| "own" }` | `{ blog, secret }`: a new key, shown once. With `kind` also an issue in Todo for the developer: to make a blog or to teach the one there is | owner |
| `PUT …/blog` | `{ address }` | `{ blog }`, asked at once whether it takes articles | owner |
| `DELETE …/blog` | | 204; the articles stay in the blog | owner |

```ts
type Blog = { address: string | null; languages: string[]; works: boolean | null; error: string; checkedAt: string | null; issue: string | null };
```

- The address is `https://`, open to the internet and without redirects. A blog next to the API, whose name leads from there into its
  own network, needs its hosts in `TRUSTED_HOSTS` of the API (`blog.example.com,example.com`: the one that takes articles and the one
  of the pages); only port 443 of them is open. The key is encrypted with `SECRETS_KEY`: without it 409.
- A language that failed is sent again in 1, 5, 30, 120 and 720 minutes after `5xx`, `408`, `429` and silence; after other answers it
  waits for a person.
- Half a minute after sending the API opens the page the blog has named and writes down in `live` what search engines find there.
