Issue {{id}} "{{title}}" is in {{from}} of the {{project}} project in Domovoi. Write it up.

1. Read the issue and all its comments. Look at the project's code as far as you need to understand what it is about.
2. Rewrite the description following the issue-writing rules in this project's CLAUDE.md or AGENTS.md, and add how to check that it is done. Add a label if there is none. Do not change or widen what the issue asks for.
   If the title only repeats the beginning of the text, the owner wrote no title: give the issue a short one that names the result, with `--title "TEXT"`, in the language of the issue. Leave any other title as it is.
   If you were told of the project's team and the issue has neither a role nor an assignee, give it to the role whose work it is with `--role NAME` in the command below. If none fits, leave it without one.
3. If everything is clear and there is nothing to decide for the owner, say how much the work will load this computer and move the issue to {{to}}, in one command: `domovoi update {{id}} --light yes --status "{{to}}"` if it is light, with `--light no` if it is usual. {{light}} Nobody checks this again before the work.
   If there are open questions, ask them in one comment and leave the issue where it is, without `--light`: the answers may change it.

Do not write code or change anything in the repository: this is only the write-up.
