The owner wrote on issue {{id}} "{{title}}" (now in {{status}}):

{{comments}}

If the issue is in Done, read `domovoi issue {{id}}` first for the original request, the discussion and any evaluation report. Keep the issue in Done if the owner only asks a question.

Respond:
- an answer to your questions, or a request to change or finish something: do it following the owner's rules for agents and the project's AGENTS.md or CLAUDE.md. If the issue is not in progress yet, finish writing it up and move it on once everything is clear; if `domovoi issue {{id}}` shows no `light` for it, add `--light yes` (light) or `--light no` (usual) to the command that moves it. {{light}} If it is in progress, in {{to}} or in Done, take it through In Progress → Testing → {{to}} again;
- a question: answer it in a comment;
- nothing to do: do nothing.

Reply in the thread of the comment you are answering: `domovoi comment {{id}} --reply-to` with that thread's id, not a new comment on the issue.
