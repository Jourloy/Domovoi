# Videos

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

A video is a special kind of issue: it has an issue number, an issue's comments, questions, history and deletion (the
`/issues/{identifier}` routes and those nested in it), and instead of a status, a stage from its project's process. From
the moment it is created, a video is visible to members in the general list of issues and counts in the project's
counters. At the idea stage the author is considered the assignee, after that whoever is responsible for the current
stage. Published videos count as completed issues. An agent gets videos through a separate stage queue. The status
follows the stage. An attempt to change a video's status, assignee or project through `PATCH /issues/…` returns 400.

The exception is videos imported from YouTube outside the process (`imported: true`). They keep their number, link,
discussion and analytics. They are not in the list and counters of issues, the agents' queue or "Waiting for you". The
stage only indicates whether the video is out. Such videos cannot be moved between stages and their publications cannot
be changed (409). Linking YouTube to a video created in the project leaves `imported: false`.

| Stage | Who does it | What is next |
| --- | --- | --- |
| `idea` | author | `submit` → `brief` |
| `brief` | a person or an agent writes the brief | `submit` → `brief_review` |
| `brief_review` | a person or the brief evaluator | `accept` → `production`, `return` → `brief` |
| `production` | a person or an agent uploads a version | `submit` → `video_check` |
| `video_check` | an agent evaluates the latest version | evaluation passed → `review`, changes needed → `production` |
| `review` | a person watches the version | `accept` → `publication`, `return` → `production` |
| `publication` | a person chooses languages, then posts the video and marks each platform | `localize` → `localization`, last mark → `published`, `return` → `production` |
| `localization` | a person or an agent translates the accepted version and writes the texts for platforms | `submit` → `publication` |
| `published` | | mark removed → `publication`, `localize` → `localization` |

Texts for platforms and translations are made only after acceptance. `submit` and `accept` go past `localization`: only
a person sends a video there with `localize`, as many times as they like, for example to add a language or fix a
translation.

Any of the seven work stages can be turned off in the project's process. The video goes past it: `submit` and `accept`
lead to the next stage that is on, or to `published` if there is none. A review has nothing to look at without the work
itself, so `brief_review` is on only together with `brief`, and `review` only with `production`. `video_check` needs
`production`, `review` and an assigned agent. The evaluation is off by default. `localization` is on only together with
`publication`, from which videos get there. Otherwise the API saves them as turned off. At least one stage stays on
(400). A video that is at a stage when it is turned off stays there and moves on with the usual action. Without `review`
the latest version is considered accepted. From `publication` a video is sent back to `production`, without it to
`brief`, and if both are off it cannot be sent back (409).

```ts
type WorkStage = "brief" | "brief_review" | "production" | "video_check" | "review" | "localization" | "publication";
type VideoStage = "idea" | WorkStage | "published";
type Platform = "youtube" | "tiktok" | "instagram";

type VideoMark = { stage: VideoStage; stageAt: string; assignee: User | null }; // who is responsible for the stage

// The project's process: a video cannot be created without it.
type VideoWorkflow = {
  projectId: string;
  platforms: Platform[]; // platforms of a new video, at least one
  channelIds: string[]; // one publication for each chosen YouTube channel
  stages: { // all seven, in order
    stage: WorkStage; enabled: boolean; assignee: User | null; instructions: string; files: StageFile[];
  }[];
};

// A file to take into account at the stage. The link is signed for 12–18 hours; null without storage.
type StageFile = { id: string; fileName: string; size: number; downloadUrl: string | null };

type Video = {
  imported: boolean;
  format: "video" | "short" | "stream";
  id: string; identifier: string; title: string;
  idea: string; brief: string; // Markdown
  project: { id: string; name: string };
  stage: VideoStage; stageAt: string;
  assignee: User | null; instructions: string; files: StageFile[]; // of the current stage, from the project's process
  creator: User; publishAt: string | null; // when the video should come out
  posts: {
    id: string; platform: Platform; title: string; text: string; url: string | null; publishedAt: string | null;
    channelId: string | null; channel: string | null; youtubeId: string | null;
    scheduledAt: string | null; // scheduled release date on YouTube
    language: string | null; // what to write the texts in: the translation's language, else the channel's, else the video's
    translation: string | null; // which translation comes out here; null means the video itself
  }[];
  versionCount: number; acceptedVersionId: string | null; // translations are not counted in versionCount
  language: string | null; languages: string[]; // the video's language and what it is translated into, codes like "en"
  questionId: string | null; commentCount: number; createdAt: string; updatedAt: string;
  versions: { // newest first
    id: string; number: number; language: string | null; // the translation's language; null means the video itself
    author: User; fileName: string; // the file name on the computer of whoever uploaded it
    contentType: string; size: number;
    createdAt: string; url: string; downloadUrl: string; // links signed for 12–18 hours
  }[];
};
```

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/video-workflows` | | `{ workflows: VideoWorkflow[] }` | member, agent |
| `PUT /workspaces/{slug}/video-workflows/{projectId}` | `{ platforms, channelIds?, stages: {stage, enabled, assigneeId, instructions?, files?: id[]}[] }` | `{ workflow }` | person |
| `POST …/video-workflows/{projectId}/files` | `{ fileName, size }` | `{ upload: {id, partSize, parts: string[]} }` | person |
| `POST …/video-workflows/{projectId}/files/{uploadId}/complete` | | `{ file: StageFile }` | person |
| `GET /workspaces/{slug}/videos?project=…&stage=…&offset=…` | | `{ videos: Video[] }` | member, agent |
| `POST /workspaces/{slug}/videos` | `{ projectId, title, idea?, format?, publishAt?, youtube?: { channelId, youtubeId } }` | `{ video }` at the `idea` stage, `published` when imported | person |
| `GET /workspaces/{slug}/videos/{identifier}` | | `{ video }` | member, agent |
| `PATCH /workspaces/{slug}/videos/{identifier}` | `{ title?, idea?, brief?, format?, publishAt?, platforms?, addChannelId?, channelLanguage?, removePostId?, posts?: {id?, platform, title?, text?}[] }`; `publishAt: null` removes the date | `{ video }` | person; an agent can change `brief` at the `brief` stage and `posts` at `localization` |
| `POST …/videos/{identifier}/submit` | | `{ video }` at the next stage | person, responsible agent |
| `POST …/videos/{identifier}/accept` | `{ versionId? }` | `{ video }` | person; at `brief_review` the responsible agent too |
| `POST …/videos/{identifier}/return` | `{ comment }`: what to fix | `{ video }` | person; at `brief_review` the responsible agent too |
| `POST …/videos/{identifier}/localize` | `{ language, languages?, posts?: {[id]: language}, comment? }` | `{ video }` at `localization` | person |
| `POST …/videos/{identifier}/versions` | `{ fileName, size, language? }` | `{ upload: {id, partSize, parts: string[]} }` | person at `production`, `review` and `localization`, responsible agent at `production` and `localization` |
| `POST …/videos/{identifier}/versions/{uploadId}/complete` | | `{ video }` with the new version | whoever uploaded it |
| `PUT …/videos/{identifier}/posts/{postId}/published` | `{ url? }` (`https://` only) or `{ channelId?, youtubeId }` | `{ video }` | person |
| `DELETE …/videos/{identifier}/posts/{postId}/published` | | `{ video }` | person |

If `PUT …/video-workflows` gives a stage to another agent, the videos at that stage start it over: a new `stageAt`,
`questionId` cleared.

For each channel a video has its own texts, link and release date. With no channels chosen, YouTube keeps a single
publication. To edit a text or mark a release, give the publication's id. The platform name works as long as there is
only one publication on it. The `domovoi video-post` command has `--post ID` for this. A publication that is already out
cannot be removed from the plan until its mark is removed. When `youtubeId` is linked, the API checks the channel and
takes the link and release date from YouTube. On import through `POST …/videos` the title comes from YouTube as well.
Linking again returns 409.

- `localize` sets the video's language and the translation languages and adds a publication for each language on each
  platform. `posts` says which of the existing publications to give to a translation: this is how a channel in German
  gets the German version and not the original one. A publication of the original version stays on each platform. If a
  language is removed, the publications in it that are not out are deleted, while the channel stays and gets the
  original version. `comment` is written as an ordinary comment with the same time as the new `stageAt`. A translation
  needs an accepted version; without languages you can order the texts alone.
- A translation is a version with `language`; it is uploaded only at `localization`. Numbering is shared, so a
  translation of the accepted version has a higher number than that version. A translation with a lower number was made
  from an old version and does not count. `channelLanguage` together with `addChannelId` gives the new channel to the
  publication of this translation.
- An agent can be given `brief`, `brief_review`, `production`, `video_check` and `localization`. A finished video is
  accepted and published by a person. An agent does not touch a stage someone else is responsible for (409).
- At `video_check` the agent sends its report through `POST …/issues/{identifier}/evaluation`. It evaluates the latest
  original (the path is in `cut.path` of the `domovoi video` command). A person can call `return` or move on to the
  review with `accept` and the latest `versionId`. Final acceptance still happens at `review`.
- An agent sends a brief back at most three times in a row, after that `return` responds to it with 409 until a person
  writes or does something in the video: otherwise two agents could argue forever.
- Stage files are uploaded before the process is saved, in the same way as versions, up to 100 MB. `PUT` of the process
  puts a file into a stage by id and deletes those that are not in the stage's list; up to 20 files per stage. Files
  that have not made it into a process are deleted after two days.
- List filters can be repeated, as with issues. `offset` sets the number of videos to skip, 0 by default. At most 500
  videos are returned at a time. The API takes active issues first, then the latest publications. Within a page videos
  are ordered by `publishAt`, those without a date last. `idea`, `brief`, `instructions` and the platform texts are
  empty in it, `versions` and `files` are `[]`.
- `submit` without a brief or without a version is 409. At `localization` an agent gets 409 until there is a translation
  into each of `languages` and the texts of all publications that are not out: descriptions, and for YouTube titles too.
  A person can return the video to publication earlier. A title is up to 100 characters, a description up to 5,000,
  stage instructions up to 10,000.
- At the `review` stage `accept` requires the `versionId` of the latest version: if a new one came while the person was
  watching, the response is 409. A video that came back for changes is accepted again, old versions stay.
- `return` writes `comment` as an ordinary comment with the same time as the new `stageAt`. If the video is already out
  on at least one platform, it cannot be sent back (409).
- A version is an MP4, MOV or WebM of up to 2 GB. The file goes past the API straight to storage: the client cuts it by
  `partSize` and sends each part with `PUT` to its own link from `parts`, then calls `complete`. If the size in storage
  does not match `size`, 409. Without storage (`MINIO_ENDPOINT`) an upload responds with 409, everything else works.
- Deleting a video (`DELETE /issues/{identifier}`) also deletes the files of all its versions, see "Attachments". Linked
  videos stay on YouTube. The API remembers their IDs for the project so that they do not come back on the next sync or
  when the channel is reconnected. They can be added to the project manually.
- A change of the process produces an event in the change stream, just like a change of a video.

The desktop app starts the responsible agent once for each `stageAt`. That run also reads the comments left before it,
so remarks made during the review do not start anyone by themselves, except for an `@mention`. If the agent finished but
did not hand over the video and did not ask anything, the app leaves a question on the video. The app downloads the
stage files itself and gives the agent their paths (`domovoi video`): the network in the agent's sandbox is closed.

A comment like `v2 0:07` means the seventh second of version 2: the site turns it into a link to that moment.

### YouTube channels and publication analytics

In Google Cloud, enable YouTube Data API v3 and YouTube Analytics API. Register an OAuth web client with the redirect
address `<APP_ORIGIN>/youtube/callback`. The API reads `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`,
`YOUTUBE_REDIRECT_URI` (the same address) and `SECRETS_KEY`. This is a separate connection for reading data; it does not
change how people sign in to Domovoi. The owner goes through the connection separately for each channel.

All paths below have the prefix `/workspaces/{slug}`. These methods are not available to agents.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /channels` | | `{ configured, channels: {id, externalId, name, language, projectId, mine, collectedAt, error}[] }` | member |
| `POST /channels/start?projectId=…` | | `{ url, state }` for going to Google | owner |
| `POST /channels/connect` | `{ code, state }` | `{ id }` | owner |
| `PATCH /channels/{id}` | `{ language, projectId? }`, language up to 40 characters | 204 | the owner who connected it |
| `POST /channels/{id}/sync` | | 204, collected in the background | the owner who connected it |
| `DELETE /channels/{id}` | | 204 | the owner who connected it |
| `GET /channels/{id}/uploads?projectId=…` | | `{ uploads: {id, title, publishedAt, scheduledAt, selected}[] }` | the user who connected it |
| `PATCH /channels/{id}/uploads` | `{ projectId, add: string[], remove: string[] }`: YouTube video IDs | 204 | the owner who connected it |
| `GET /projects/{id}/analytics` | | `{ posts, utm }` | member |
| `PUT /projects/{id}/utm` | `{ start, end, csv }` | `{ matched }`: the number of links found | owner |

The one-time `state` is valid for 10 minutes in the same workspace for the same user. The API keeps the refresh token
encrypted. Disconnecting deletes the token, catalog and metrics and keeps the texts, dates and links of publications.

On connection, a `projectId` from the same workspace turns on automatic import into the project. Without it the owner
chooses videos manually. For a connected channel, `PATCH /channels/{id}` with `projectId: null` turns on manual
selection; without the `projectId` field the mode is kept. When the mode or project changes, earlier links stay in
place. In both modes the API updates the dates and statistics of linked videos.

Without `projectId` the `uploads` list contains only free public videos. With it, scheduled releases and the imported
videos of the chosen project (`selected: true`) are available too. Dates can be `null`. One video of a channel can be
linked to only one project. `PATCH` applies both lists in one transaction. If a video has been linked in the meantime,
belongs to another project or was created in the process, the API rejects the change (409). Clearing the mark deletes
the import together with its discussion and excludes it from automatic import for the project. Selecting it again lifts
the exclusion. On the first import, or when a channel is connected to a project without a process, the API creates a
process with this channel.

After connection, after a project is chosen, on a manual update and once a day, the API checks the whole archive. Every
five minutes it checks the last 50 uploads, scheduled releases and streams. Only public and scheduled videos get into
the project. Members see titles, links and dates. The API skips unlisted videos and private drafts without a release
date.

The API first looks for a publication by YouTube identifier or link. On automatic import without a match it links the
video to the only issue of the project at the `publication` stage whose channel and exact publication title match (if
that title is empty, the issue's title is used). If there is no such issue or there are several, the API adds the video
to the project's archive with `imported: true`. Scheduled videos stay at the `publication` stage with `scheduledAt` and
an empty `publishedAt`. `publishAt` holds the nearest scheduled date. The date is changed on YouTube. After release the
publication gets `publishedAt`. When all publications are out, the issue moves to `published`. An attempt to manually
move a scheduled release or change the mark of a synced publication returns 409. When a release is canceled on YouTube,
the date disappears from the calendar and the link from the card. The issue and discussion stay. When a date is set
again, the API finds the same issue by the video's identifier.

For `format` the API uses the
[type from YouTube Analytics](https://developers.google.com/youtube/analytics/dimensions#creatorContentType). Until the
first report it recognizes streams by their broadcast data and estimates the
[Shorts format](https://support.google.com/youtube/answer/15424877) from the duration and aspect ratio. When there is
not enough data it sets `video`. A format chosen by a person takes priority. In one pass the API updates the statistics
of up to 50 published videos. For videos younger than 30 days it requests updates about once an hour, for the rest once
a day.

A publication in `posts` has
`id, identifier, name, platform, publishedAt, channelId, channel, language, url, metrics, refreshedAt`. Only the person
who connected the channel sees its `metrics` and `refreshedAt`, everyone else gets `null` there. Each YouTube Analytics
day in Pacific Time is a row `[date, views, likes, comments, shares, minutes watched, new subscribers]`. The game's
daily numbers are in UTC. The comparison before and after release takes all traffic sources into account.

`utm` contains the latest import for this game, `{ start, end, importedAt, rows }`, or `null`. A report row has
`platform, channelId, channel, postId, title, visits, tracked, wishlists, purchases`. For a profile link `postId` and
`title` are empty. The dates of the period are sent as `YYYY-MM-DD`. The CSV from Steamworks UTM Analytics needs the
columns `Source, Medium, Campaign, Content, Total Visits, Tracked Visits, Wishlists, Purchases`. The tags may have the
`UTM` prefix. The separator is a comma, semicolon or tab. One row per combination of tags for the period.

- `utm_campaign=domovoi-<Steam App ID>`, `utm_source=youtube|tiktok|instagram`.
- For a video `utm_medium=video`, `utm_content` is the publication's id.
- For a profile `utm_medium=profile`, `utm_content` is the YouTube channel's id, or the project's id for TikTok and
  Instagram.

An import replaces the previous summary entirely. Links that are not Domovoi's are skipped. If there are no matches,
tags are duplicated or the file contains an error, the API responds with 400 and keeps the previous data.
