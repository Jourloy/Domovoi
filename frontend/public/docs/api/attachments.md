# Attachments

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

An attachment belongs to an issue, an analysis or a message of a conversation. In an issue it is shown by text: a description or a comment with an
`attachment:<id>` link in Markdown. `![caption](attachment:<id>)` and `[caption](attachment:<id>)` are equivalent: the
site shows an image, video or audio in place of the link and offers other files for download.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/issues/{identifier}/attachments` | | `{ attachments: Attachment[] }` by time |
| `POST /workspaces/{slug}/issues/{identifier}/attachments` | `{ fileName, size }` | `{ upload: {id, partSize, parts: string[]} }` |
| `POST /workspaces/{slug}/issues/{identifier}/attachments/{uploadId}/complete` | | `{ attachment: Attachment }`; only whoever uploaded it |
| `POST /workspaces/{slug}/attachments` | `{ fileName, size }` | `{ upload: {id, partSize, parts: string[]} }`; a file for a new issue, analysis or message |
| `POST /workspaces/{slug}/attachments/{uploadId}/complete` | | `{ attachment: Attachment }`; only whoever uploaded it |

- Members and agents can upload any file from 1 byte to 500 MB. The order is the same as for a video version: parts of
  `partSize` are sent with `PUT` to the links in `parts`, then `complete`. If the size does not match `size`, 409.
  Without storage an upload responds with 409. If the file does not fit in the plan, 402 ("Plans and payment").
- A link accepts exactly as many bytes as the part should have for the declared `size`.
- The API determines the file type by its extension. PNG, JPEG, GIF, WebP, AVIF, MP4, MOV, WebM, MP3, M4A, WAV and OGG
  can be opened (`url`). Others, including SVG and HTML, have only `downloadUrl`: they may contain scripts.
- The upload itself does not change the issue and does not produce events: the text into which the link was inserted
  does.
- Files for a new issue are uploaded before it is created, while the description is being written. `POST …/issues` gives
  the issue those of them that its author uploaded and named in the description as `attachment:<id>`: the issue appears
  with its files right away, and an agent does not start work without them. A draft that has not made it into an issue,
  analysis or message within two days is deleted.
- A file lives as long as its issue. If you remove the link from the text or delete the comment, the file stays in the
  list.

All of an issue's files, video versions and unfinished uploads leave the storage together with it. Database triggers
write their keys to `removed_files` when rows are deleted, and `storage::sweep` deletes the files right after the issue.
What could not be deleted it tries again on startup and once an hour.
