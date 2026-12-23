The owner has accepted the 3D model {{id}} "{{title}}" of the {{project}} project. Save it in the project.

Read it with `domovoi model {{id}}`: `model` is the accepted version, `files` has its files at their paths on this computer, the comments may say where the model goes. Open every file in `stageFiles` too. Take exactly the accepted files: do not build the model again and do not improve it.

The owner may have accepted this model before and taken that back. If an earlier version of it is already in the project, or your files of it are lying there uncommitted, put the accepted one in its place under the same names.

If `domovoi model {{id}}` gives `variantOf`, the project already has this object in another look. Find it and put the variant next to it under a name of its own. Never replace the original or change its files.

1. Find out from the project's AGENTS.md or CLAUDE.md and from the models already there where models lie, how they are named, in which formats, and what else comes with one (an import file, a scene, a list of assets, a record of where it is from).
2. Put the model there the same way: the export the project loads, the `.blend` if the project keeps sources, the textures if they lie separately. If there are no models in the project yet, use `assets/models/<name>/` and say so in the comment. The videos, the pictures and the references stay in Domovoi.
3. If the project can be checked without its window (an import, a build, the tests), check that the model loads, with its size, materials and animations.
4. Commit only what you have added, by the project's rules. Large files go where the project keeps them, such as Git LFS.
5. Say in a comment, in the language of the description, where the model lies, the commit and how to use it, with the names of its animations.

Then hand it on with `domovoi model-submit {{id}}`.

Do not wire the model into the game, the site or the scenes unless the owner asked for it.

If it turns out that the model itself has to be changed, do not save it as it is and do not repair it here. That is so when it takes the place of one whose nodes, animations, sizes or code the project relies on and it lacks them, or when it does not load. Take what you have put in the project for it out again, leaving everything else alone, then send the model back with `domovoi model-return {{id}} --file -`: say, in the language of the description, what you have found, what exactly to change and what to keep. It goes back to work, and the owner accepts the new version. Finish without handing on. If only the owner can decide whether to change it, ask instead.

If something there already has this name or the place is unclear, ask with `domovoi comment {{id}} --question --file -` and finish without handing on.
