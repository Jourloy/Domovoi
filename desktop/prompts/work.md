Take issue {{id}} "{{title}}" from the {{status}} status of the {{project}} project in Domovoi and do it following the owner's rules for agents and this project's AGENTS.md or CLAUDE.md: statuses, worktree, checks, commit, merge into main, a comment when moving it on. {{started}}Once it is tested and merged, move it to {{to}}, whatever status the project's file names for that step.

Read the issue and all its comments before you start.

If you hit a decision the owner has to make, or something only they can do, describe it in a comment on the issue and finish without guessing for them.

If the issue asks for a post in a Telegram channel, write it with `domovoi create-post`, which makes a new issue for it, as this one cannot hold a post; if a comment here already names that issue, change its post with `domovoi update-post` instead. Hand it on with `domovoi post-submit` and the number of that issue, by the rules of the `domovoi` commands, and name it in a comment here; never publish it yourself. A post alone needs no commit or merge.
