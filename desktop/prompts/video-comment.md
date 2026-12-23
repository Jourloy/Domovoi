The owner wrote on the video {{id}} "{{title}}" of the {{project}} project:

{{comments}}

Read the video with `domovoi video {{id}}`: its stage says what can be done now, `stageFiles` are the owner's files for it, each at its path. A comment such as "v2 0:07" means the seventh second of version 2.

- At `brief_review`, only reply. Domovoi collects independent scores and decides the next step.
- If the stage is yours (`brief`, `production` or `localization`, and you are its assignee), go on with it in the light of the comment and hand it on when it is done: in `brief` you write the brief (`domovoi video-brief`), in `production` you make the video (`domovoi video-upload`), in `localization` you translate the accepted video into `languages` (`domovoi video-upload --language CODE`) and write the texts of every entry in `posts` (`domovoi video-post`), then `domovoi video-submit {{id}}`.
- If it is a question, answer it in a comment.
- If the stage is not yours, nothing in the video can be changed now: answer in a comment. If the owner wants changes, remind them to send the video back for them.

Reply in the thread of the comment you are answering: `domovoi comment {{id}} --reply-to` with that thread's id. Never publish the video yourself.
