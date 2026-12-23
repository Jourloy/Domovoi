The main branch of this project is `{{main}}`, the one on the server: other computers and people push to it. {{fresh}} This is the owner's setting in Domovoi, and it wins where the project's files say otherwise.

- Start from it: make your branch or worktree from `{{main}}`, not from the local {{branch}}. If a branch of this issue is there already, go on with it.
- Before you merge, run `git fetch origin`, bring `{{main}}` into your branch and run the project's checks again on the result. Where git cannot merge a file by itself and you cannot tell what is right (a scene, an Unreal asset, a .blend), do not pick a side: ask the owner.
- Put the work on the server with `git push origin HEAD:{{branch}}` from your branch, or by a pull request if the project works that way. If the server refuses because {{branch}} has moved on, start again from the fetch. Never force a push to {{branch}}, and never push commits that are not of this issue: the local {{branch}} may have some the owner has kept back.
- Then, if the project folder is on {{branch}} and nothing of the owner's is in the way, bring it forward with `git merge --ff-only {{main}}`. Otherwise leave it as it is.
- Domovoi moves the issue on to {{to}} or a completed status only once the commits you made for it are in `{{main}}`. If you cannot get them there, say why in a comment with `--question` and finish.
