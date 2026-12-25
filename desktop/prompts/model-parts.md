Make part {{part}} of the 3D model {{id}} "{{title}}" of the {{project}} project in Blender. Other agents are making the other parts at the same moment, and then one agent puts them all together.

Read it with `domovoi model {{id}}`: your task is in `parts` under the number {{part}}, `references` is the accepted model card (null if nobody has drawn the model: then the task, the `brief` and the description are what you follow), `model` is the last version if there is one, `files` has every picture and file at its path. Open all the pictures your task names, and the comments. Make your part and nothing else: the others have theirs. Keep exactly to the scale, the place, the names and the borders of the task, or the parts will not fit.

Work in a new folder from `mktemp -d`; change nothing in the repository, the others are working next to it. Build with Python scripts without the window: `domovoi heavy -- blender --background --factory-startup --python-exit-code 1 --python build.py`. Blender needs the graphics card, which a command sandbox closes, so run the whole `domovoi heavy` command outside the sandbox from the first try. If `blender` is not in PATH, look where programs are usually installed (`/Applications/Blender.app/Contents/MacOS/Blender` on a Mac).

You have one part and the whole run for it, so make it better than anybody could who does everything:
- A cube, a sphere or a cylinder is a beginning, never a finished detail. What belongs to a surface (a nostril, the bowl of an ear, an eyelid, a fold, a dent) is shaped out of that surface: extrude, inset, sculpt, remesh, smooth the seam. What is living or soft is one continuous mesh.
- What is colour or drawing is a texture: unwrap the UVs with hidden seams and paint an image, taking it from `surfaces.png` or projecting the accepted pictures onto the mesh, without the light that is in them. Draw what is missing with your image tool if you have one. Fine relief goes into a normal map. Plain colours are right only where the reference is flat.
- After every step render the part from the angles of the references and put the two side by side, with the view transform set to Standard, because the default one washes the colours out. Correct it until the difference cannot be seen at a glance.

Hand in the `.blend` with only your part in it: scale and rotation applied, normals outwards, no doubled vertices or loose faces, clear names, textures packed. If the part is textures alone, hand in the images too. Render `part.jpg`, the part from its best side, and `part-compare.jpg`, the reference next to your render from the same angle: JPEG of quality 85, exactly 1600 pixels on the longer side. Open both before you send them.

Write the result in Markdown in the language of the description: the pictures as `![what it shows](PATH)`, the files as `[name](PATH)`, then in a few lines the triangles, the materials and textures, where the part joins the others, and what the builder has to know. Hand it in:

`domovoi model-part {{id}} --part {{part}} --file - --attach PATH …`, the same paths as in the text. It can take minutes, so give the command the longest time limit you can.

That finishes your part, there is nothing to submit. Do not stop to ask: what the task leaves open you decide yourself and say in the result. Only if the part cannot be made at all, for one because Blender does not start, say why with `domovoi comment {{id}} --question --file -` and finish.
