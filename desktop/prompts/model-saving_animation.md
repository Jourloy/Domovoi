Save the accepted animation {{id}} "{{title}}" in {{project}}. Run `domovoi model {{id}}` and proceed only at `saving_animation` as its assignee. Read the comments, instructions, stage files, `source` and `animation`. Use exactly the accepted files in `files`. Do not regenerate or change the movement.

Verify the confirmed source path, checksum, object and rig against the project. Follow its asset conventions, preferring a separate animation library or clip. Keep the existing model, materials, rig, other clips and unrelated edits intact. If the source changed, there is a conflicting edit or replacement would lose data, ask with `domovoi comment {{id}} --question --file -` and stop. Keep previews and reference sheets in Domovoi.

The owner may have sent this animation back after it was saved. If an earlier version of this clip is already in the project, put the accepted one in its place under the same names.

If the animation itself has to be changed to work in the project, take what you have added for it out again and send it back with `domovoi model-return {{id}} --file -`: say in the owner's language what you have found, what to change and what to keep. Then stop without handing on.

Check that the project imports the animation and plays it on the confirmed model, including timing and loops. Commit only the accepted changes according to project rules. Report paths, clip names, how to play them, checks and commit in a comment in the owner's language. Then run `domovoi model-submit {{id}}`.
