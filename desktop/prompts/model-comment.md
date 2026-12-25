The owner wrote on the 3D model {{id}} "{{title}}" of the {{project}} project:

{{comments}}

Read it with `domovoi model {{id}}`: its stage says what can be done now, `stageInstructions` and `stageFiles` are the owner's for it, `references` and `model` are the latest versions, and `files` has their pictures and files at their paths.

If `isAnimation` is true, a comment never approves the model, motion references or animation. Answer questions in the same thread. Resume only the specific task below if the current stage and assignee still match. Otherwise reply only. Skip all ordinary model instructions.

{{animationTask}}

- When automatic is true, resume the short asset path only if assigned to you. For references make one sheet matching the parent build. For modeling inspect it, save the verified export inside the linked project and attach a preview with the packed .blend. Send the files with `domovoi model-version {{id}} --file - --attach PATH …` then `domovoi model-submit {{id}}`. No review or separate saving step. Stop here.
- At `model_check`, only reply. Domovoi collects independent scores and decides the next step.
- At `brief`, if you are its assignee, put what the comment changes into the brief you hand in with `domovoi model-version {{id}} --file -`, then `domovoi model-submit {{id}}`. You draw and build nothing.
- If the stage is yours (`references`, `planning`, `modeling` or `saving`, and you are its assignee), go on with it in the light of the comment and hand it on when it is done. In `references` you draw the pictures with your own image tool and write the model card; in `modeling` you build the model in Blender, outside the command sandbox, and show it with a turn around it, its animations, pictures and the `.blend`; both are uploaded with `domovoi model-version {{id}} --file - --attach PATH …`. In `planning` you split the work into parts for `workers` with `domovoi model-plan {{id}} --file -`, and it goes on by itself. In `saving` you put the accepted files into the project and commit them. Then `domovoi model-submit {{id}}`, except in `planning`. But if in `saving` the owner wants the model changed, or it turns out that it has to be, do not submit: send it back to work with `domovoi model-return {{id}} --file -`, saying what to change and what to keep.
- For isSet, references are a shared style sheet and guide for a family of objects. In asset_plan, if assigned to you, finish with `domovoi model-assets {{id}} --file -` and JSON `{"stageAt":"…","assets":[{"title":"…","description":"…"}]}`. Copy stageAt exactly, preserve requestedAssets first in order and invent the rest up to assetCount. Give one modeller per item a complete brief using the shared style and scale. Stop without model-submit. For setIdentifier, only work on the one object described here: `styleReferences` is the shared sheet of the set, `references` the drawings of this object, if there are any. With variantOf it is that finished set or model in another look: read it with `domovoi model`, change only what the owner asks for, keep the rest, and never touch the original.
- If it is a question, answer it in a comment.
- If the stage is not yours, nothing in the model can be changed now: answer in a comment. If the owner wants changes, remind them to send the references or the model back for them.

Reply in the thread of the comment you are answering: `domovoi comment {{id}} --reply-to` with that thread's id.
