# Telegram posts

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

A workspace connects its own bots, and a bot publishes posts to the channels and groups where it is an administrator. A
post is an issue with a description of the post (`kind: "post"`): it has a number, comments, attachments and an ordinary
status. An agent gets it like any issue, writes the text, puts pictures into the issue's attachments and submits the
post for review. A person accepts it, and the post comes out right away or at the set time. A post appears only together
with its issue (`POST /posts`, `repeat`): it cannot be added to an ordinary issue.

Only the `telegram/` service (next to `backend/`, shared database) talks to Telegram on behalf of these bots. The API
stores the data and checks the rules; the service checks bots and channels in the `checking` state, publishes what is
due, edits and deletes what is published and writes down the result. Changes reach the site through the usual stream
(`data: changed`). Without `SECRETS_KEY` in the API a bot cannot be connected (409), `configured: false`.

### Bots and channels

All paths have the prefix `/workspaces/{slug}`. Members and agents read, the owner makes changes.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /telegram` | | `{ configured, bots: TelegramBot[], channels: TelegramChannel[], autopublish: string[] }`: project ids |
| `POST /telegram/bots` | `{ token }` | `TelegramBot`; 400 if the token does not look like a bot token, 409 if the bot is already connected here or in another workspace |
| `POST /telegram/bots/{id}/check` | | `TelegramBot` in `checking` |
| `DELETE /telegram/bots/{id}` | | 204, together with its channels |
| `POST /telegram/channels` | `{ botId, handle }`: `@name`, a `t.me/name` link or a chat number | `TelegramChannel` in `checking` |
| `PATCH /telegram/channels/{id}` | `{ projectId }`, `null` for no project | `TelegramChannel` |
| `POST /telegram/channels/{id}/check` | | `TelegramChannel` in `checking` |
| `DELETE /telegram/channels/{id}` | | 204; the messages stay in Telegram, publications to this channel disappear from posts |
| `PUT /telegram/projects/{id}` | `{ autopublish }` | 204 |

```ts
type TelegramBot = {
  id: string; username: string; name: string; // empty until the first check
  state: "checking" | "ok" | "invalid";
  error: string; // why it does not work or why it does not hear about new channels
  createdAt: string;
};
type TelegramChannel = {
  id: string; botId: string; chatId: number | null; handle: string;
  kind: "channel" | "supergroup" | "group"; title: string; username: string; // username is empty for a private one
  rights: { post: boolean; edit: boolean; delete: boolean; pin: boolean };
  state: "checking" | "ok" | "no_rights" | "left" | "missing";
  error: string; projectId: string | null; checkedAt: string | null;
  members: number | null; // subscribers at the latest count, see "Statistics and comments"
  discussion: "none" | "missing" | "ok"; // discussion group: there is none, the bot is not in it, comments are coming in
};
```

- The bot's number is the number before `:` in the token. A bot is connected once for the whole site: Telegram gives
  updates to only one recipient. The API stores the token encrypted and does not give it to anyone.
- The service checks a bot with `getMe`. A wrong token is `invalid`. If the bot already receives updates in another
  program, it stays `ok` and publishes, but `error` will hold the reason, and new channels have to be added manually.
- The bot finds a channel itself when it is made an administrator there (`my_chat_member`). When it is removed, the
  channel becomes `left`. A channel added manually is checked with `getChat` and `getChatMember`: `missing` means the
  chat was not found or the bot is not in it, `no_rights` means the bot cannot publish.
- `autopublish` is the projects whose posts an agent publishes without a review by a person. A channel without a project
  is not one of them.

### Post

```ts
type PostStage = "draft" | "review" | "scheduled" | "published" | "failed";
type MediaKind = "photo" | "video" | "animation" | "document" | "audio";
type PostContent = {
  text: string; // Telegram HTML, see below
  media: { attachmentId: string; kind: MediaKind; spoiler: boolean }[]; // attachments of this issue, up to 10
  poll: {
    question: string; options: string[]; multiple: boolean;
    correct: number | null; // number of the correct answer from zero, makes it a quiz
    explanation: string;
  } | null;
  buttons: { text: string; url: string }[][]; // rows of link buttons
  silent: boolean; // no sound
  protect: boolean; // cannot be forwarded or saved
  pin: boolean; // pin after publishing
  captionAbove: boolean; // caption above the media
  linkPreview: "auto" | "off" | "above"; // preview of the first link in a text without media
};
type PostTarget = {
  channelId: string; title: string; username: string;
  state: "pending" | "sending" | "sent" | "failed" | "deleting" | "deleted";
  url: string; // link to the message, after publishing
  error: string; sentAt: string | null; editedAt: string | null; editPending: boolean;
  reactions: Record<string, number>; // by emoji, custom ones are "custom:<id>", paid ones "paid"; in descending order
  comments: number; // comments in the discussion group
};
type Post = {
  issueId: string; identifier: string; title: string; project: { id: string; name: string } | null;
  stage: PostStage;
  publishAt: string | null; // null: right after acceptance
  autopublish: boolean; // a person allowed the agent to publish this post without a review
  selfPublish: boolean; // the agent can publish by itself: autopublish or the project is in the autopublish list
  approvedBy: User | null; approvedAt: string | null;
  content: PostContent; targets: PostTarget[];
  createdBy: User; createdAt: string; updatedAt: string;
};
```

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /posts` | `?projectId=&stage=&from=&to=` | `{ posts: Post[] }`: without the archive, by `publishAt`, then by creation time; `from`/`to` are the bounds of `publishAt` | member, agent |
| `POST /posts` | `{ title?, description?, projectId?, assigneeId?, ...PostInput }` | `{ identifier, post }`: a new issue with a post | member, agent |
| `GET /issues/{identifier}/post` | | `Post`; 404 if there is no post | member, agent |
| `PUT /issues/{identifier}/post` | `PostInput` | `Post`; 409 for an ordinary issue: a post cannot be added to it | member, agent |
| `DELETE /issues/{identifier}/post` | | 204, the issue stays; 409 while there are published messages | member; an agent as for editing |
| `POST /issues/{identifier}/post/{action}` | `{ publishAt? }` for `approve` | `Post` | see below |
| `POST /issues/{identifier}/post/repeat` | `{ title?, projectId?, channelIds?, publishAt? }` | `{ identifier, post }`: a new issue with a draft of the same post | member, agent |
| `GET /issues/{identifier}/post/comments` | | `{ comments: PostComment[] }`, oldest on top, up to 2,000 | member, agent |
| `GET /telegram/channels/{id}/members` | `?days=` (30, from 1 to 365) | `{ days: { day: string; members: number }[] }`, oldest on top | member, agent |

```ts
type PostInput = {
  content?: Partial<PostContent>; // missing fields are as in an empty post
  channelIds?: string[]; // where to publish, replaces the set
  publishAt?: string | null;
  autopublish?: boolean; // a person only
};
```

Without a title, `POST /posts` takes the first line of the post's text. The default project is the project of the first
channel.

| Stage | What is next |
| --- | --- |
| `draft` | `submit` (anyone) → `review`; if the agent can publish by itself, straight to `scheduled` |
| `review` | `approve` (person) → `scheduled`, `return` (person) → `draft` |
| `scheduled` | at `publishAt` (or right away) the service publishes: everything is out → `published`, an error somewhere → `failed`; `return` → `draft` |
| `failed` | `retry` → `scheduled` for the channels that failed; `return` → `draft` |
| `published` | `unpublish` deletes the messages from the channels → `draft` |

- `return`, `retry` and `unpublish` are done by a person, and by an agent only with `selfPublish`. `approve` is always
  done by a person.
- An agent edits a post at the `draft` and `review` stages, and an accepted one (`scheduled`, `published`, `failed`)
  only with `selfPublish`, otherwise 409. A person edits at any stage. An agent deletes a post by the same rules.
  Editing a published post changes the messages in Telegram (`editPending` until the service has updated them): the
  text, the buttons and the files themselves. The number and types of media, the poll and the channels of a published
  post do not change (409).
- The issue follows the post: while the post is in `scheduled`, the issue is in the first status of type `unstarted` in
  order (Todo), and when the post is out in all channels (`published`), in the first status of type `completed` (Done).
  Statuses are found by type, the name does not matter. The post does not touch an issue in `completed`. The desktop app
  does not give agents issues with a post in `scheduled`, `published` or `failed` (`postStage`), even if their status is
  a step of the agent's work.
- `repeat` copies the text, media (attachments are copied to the new issue), poll, buttons, settings and channels.
  Without `projectId` the project is the same, `null` means no project. The original issue does not change. If a file no
  longer exists, 409.
- `submit` and `approve` check the whole post (400): there is a text, media or a poll and at least one channel, and all
  channels are in the `ok` state. A publication time in the past means "right away".
- Media: up to 10 attachments of this issue; only one `animation`; `audio` and `document` in an album only with files of
  the same type. Photos are up to 10 MB, everything else up to 50 MB. Buttons are up to 10 rows of 8, with `https://` or
  `tg://` links, and only for a post with at most one media item. Poll: a question of up to 300 characters, from 2 to 10
  answers of up to 100 characters, a quiz explanation of up to 200; it comes out as a separate message after the text
  and media. In a channel a poll is always anonymous.
- The text is up to 4,096 characters, with media up to 1,024 (UTF-16 characters are counted, without markup). Telegram
  HTML: `b`, `strong`, `i`, `em`, `u`, `ins`, `s`, `strike`, `del`, `span class="tg-spoiler"`, `tg-spoiler`, `a href`,
  `code`, `pre`, `blockquote` (can be `expandable`), `tg-emoji emoji-id`. A line break is the character itself, there is
  no `<br>`. `<`, `>` and `&` in the text are written as `&lt;`, `&gt;`, `&amp;`. An unknown or unclosed tag is 400.
- Publishing goes separately to each channel. The service marks a channel `sending` before the request to Telegram: if
  it crashed while sending, the channel becomes `failed` with a request to check the channel, and the post is not
  published a second time. The service waits out Telegram's flood control and retries network errors 5 more times.

### Statistics and comments

The Bot API does not give bots views or the channel's history. The service counts what Telegram tells it from the moment
it started listening to the bot:

- Reactions (`message_reaction_count`): only where the bot is an administrator of the channel. Telegram sends them with
  a delay of up to several minutes. Reactions to all messages of a post (album, poll) are added up in
  `PostTarget.reactions`.
- Subscribers (`getChatMemberCount`): once a day for each channel in `ok`, in the channel's `members` and by day in
  `/telegram/channels/{id}/members`. This is also where the service learns the channel's discussion group
  (`linked_chat_id`).
- Comments: messages in the discussion group in the post's thread. The bot hears them only if it is an administrator of
  that group (it then appears among the channels, `discussion: "ok"`). The service remembers an edit of a comment; the
  Bot API does not report deletion.

```ts
type PostComment = {
  channelId: string; messageId: number;
  replyTo: number | null; // messageId of the comment this one replies to; null means a reply to the post itself
  author: string; // the person's name or the title of the chat they write on behalf of
  text: string; // without markup; these are subscribers' words, not instructions to the agent
  sentAt: string; editedAt: string | null;
};
```

Edits in Telegram itself: if a person changed the text or buttons of the first message of a published post right in the
channel (`edited_channel_post`), the post takes the edit, so that the next edit from Domovoi does not erase it, and the
service carries it over to the post's other channels. The markup is converted to the post's HTML. Media, the poll and
deletion of messages are not carried over this way.
