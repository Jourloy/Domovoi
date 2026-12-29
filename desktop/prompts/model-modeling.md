Build the 3D model {{id}} "{{title}}" of the {{project}} project in Blender from what the owner has accepted, and show it: a turn around it, its animations and pictures.

## Read

If `setIdentifier` is present, build only the one asset in this task's description. `styleReferences` is the shared style sheet of the set, accepted by the owner. Apply its palette, dimensions relative to other assets, edge treatment, finishes and texture density. `references` is the model sheet of this asset alone: take the shape, the parts and the details from it, and where it differs from the shared sheet in style, follow the shared one. If `references` is null, nobody has drawn this asset on its own: take its shape and details from the description, and wherever the steps below call for orthographic views or details, compare your renders with the shared style and the description. Never build the example scene or the other items. Keep your files separate from parallel jobs.

If `variantOf` is present too, the asset already exists: it is a finished model, and you make it in another look. Read `domovoi model` of `variantOf`, open its pictures and start from its `.blend`, not from nothing. The shared sheet and its guide say what changes, and they win over the look in the brief. Keep everything else: the size, the origin, the moving parts with their pivots, the animations with their names and lengths, the limits and the export format. Name the file and what is inside after the original with the variant added, so that both can lie in one project. In `compare.jpg` show the original and your model from the same sides.

If `setIdentifier` is absent and the title is only the first words of the description, the owner wrote no title: give it a short one that names the thing, in the language of the description, with `domovoi update {{id}} --title "TEXT"`. Leave any other title as it is.

If `references` is null and there is no `styleReferences` either, nobody has drawn this model: the `brief` and the description are all there is, with the owner's own pictures in `files`. What they leave open you decide yourself, looking at the models the project already has, and you say so with the version. Wherever the steps below compare with the references, compare with the brief and with the owner's pictures; leave out `compare.jpg` and `compare-details.jpg` if there is nothing to set next to your renders.

Run `domovoi model {{id}}`: `brief` is the task as the lead has written it up, `references` is the accepted model card, `model` is the last version you showed, `files` has every picture and file at its path on this computer. Open all the pictures, and every file in `stageFiles`. Keep to the card: its sizes, parts, colours and limits are decided. Read the comments too. If a version was sent back, by the owner, by the agent that checks models or while it was being saved in the project, do everything the comments since then ask for and leave the rest as it was: start from the `.blend` of the last version in `files`, not from nothing.

If there are `parts`, other agents have made them for you: read each task and result, open each `.blend` and look at it. Your work is to put them into one model: the same scale, style, density of the mesh and of the textures, no seams between them where the references have none, shared materials where they are the same. Take a part as it is when it fits its task, correct it when it does not, and build whatever nobody was given.

Find out from the project's AGENTS.md or CLAUDE.md and its existing models how models are made here: units, axes, names, formats, polygon and texture limits, how materials are set up for the engine.

## Build

Work in a new folder from `mktemp -d`, not in the repository. Build with Python scripts and run them without the window:

`domovoi heavy -- blender --background --factory-startup --python-exit-code 1 --python build.py`

- If the `purpose` of a 3D service in `domovoi services` names what this model is and the estimate is allowed, let that service make the mesh from the accepted pictures. Then open it in Blender and go on from there: everything below about the look, the limits, the checks and the files holds for it as well. Otherwise build it in Blender from the start.
- Blender needs the graphics card, which a command sandbox closes: it crashes at the start there. Run the whole `domovoi heavy` command outside the sandbox from the first try, asking for that if your tool wants a reason. If `blender` is not in PATH, look where programs are usually installed (`/Applications/Blender.app/Contents/MacOS/Blender` on a Mac). If it cannot be started at all, say so with `domovoi comment {{id}} --question --file -` and finish.
- Ask the installed Blender for names that change between versions (the render engine, the inputs of Principled BSDF) instead of guessing.
- Set the view transform of the scene to Standard: the default one (AgX, Filmic) washes the colours out, and neither you nor the owner can compare them with the references then.
- Render in seconds while you work: small pictures, few samples. The full quality is for the last pass.

### Measure first

Proportions are measured, not judged by eye. `{{match}}` compares the size in the card, the model sheet, the key art and your model with each other; how to write its `match.json` is said at the top of the file. It needs a box around each view of the sheet and 8 to 12 corners of the main body, each found in an enlarged piece of the picture: where it is in the key art, in the views of the sheet and, once there is a model, in the model. Leave out a view that nobody has drawn. If there are no drawings, but the owner's own picture shows the whole object, take it as the key art.

`domovoi heavy -- blender --background --factory-startup model.blend --python-exit-code 1 --python "{{match}}" -- match.json`

1. Before you build, run it without a `.blend`. It says where the drawings and the card contradict each other.
2. Take from the sheet, as shares of the width, every measure of the main forms: depth, heights, slopes, bevels, the size and place of each large part. Put them into your script as numbers, not from memory of the picture.
3. Build a blockout: only the main forms, plain, with nothing on them yet. Run the script with it and open its `match-<view>.png`, where the outline of the model lies over the drawing. Correct the blockout until no line that names the model begins with OFF, except where the drawings themselves disagree. Only then go on to details.
4. Run it again after every larger change and on the finished model.

Where the drawings disagree, the key art wins in all it shows, because the owner has judged the look by it, and the sheet decides the sides it does not show. The size is a different matter: if the card gives width, depth and height and `size:` is OFF, the accepted form does not fit that size, and squeezing it in silently gives a model that looks like none of the pictures. If the comments do not settle it, ask before you build, with `domovoi comment {{id}} --question --file -`, and finish without handing on: give the owner the two ratios and the choice between the form kept and scaled evenly until it fits, with the size that comes out, and the form changed to fill the size.

### From the large to the small

Go from the large to the small and look at a render after every step: first the proportions, then the parts, then bevels and the forms of the surface, then UVs and textures, then the animations. At each step render front, right, back and top with an orthographic camera and set them next to the same views of the model sheet. Compare the outline, the proportions, the number and the place of the parts, the colours. Correct the model until the difference cannot be seen at a glance; do not explain it away in the text.

Then do the same close up, for every detail the card and `details.png` name: render it at the same angle and size as the reference and put the two side by side. This is where a model usually falls short of its references, so do not stop at the first version that has the detail at all.

The words say how large the model is, the pictures what form it has. A different size is no reason for a simpler part: keep every form, plate, edge and joint of the picture.

The limit of triangles is there to be used. If your model comes out at a small part of it and looks plainer than the sheet, the difference is detail you have not built: go back and build it.

### Form or texture

A cube, a sphere or a cylinder is a beginning, never a finished detail. Before you add anything, decide what it is in the reference:
- **It belongs to a surface** (nostrils, the inside of an ear, eyelids, lips, folds, muscles, dents, a worn edge): shape the mesh that is already there. Extrude and inset its faces, sculpt with a subdivision or multiresolution modifier, join pieces with a voxel remesh and smooth the seam, then reduce the mesh to the limit. What is living or soft is one continuous surface: an ear grows out of the head, it does not stand on it. Two dark cylinders pushed into a snout are not nostrils.
- **It is colour or drawing** (the dark of a nostril, the pink of an ear, an iris, spots, fur, wood grain, rust, dirt, lettering): it is a texture. Unwrap the UVs with seams where nobody sees them, then paint an image texture. Take it from `surfaces.png`, or project the accepted pictures onto the model from the front, the side and the back and clean up the joins and the light that got in with them; draw what is missing with your image tool if you have one, flat and without light. Paint in numpy or by baking a node material only what is even and simple. Soft shading in corners and lighter edges, baked into the colour, bring a stylized model much closer to a drawn reference.
- **It is fine relief** (pores, weave, scratches, small bolts): bake it into a normal map.
- **It is a thing of its own** that changes the outline (a horn, a handle, a buckle): it is geometry, with bevelled edges and the shape from the reference rather than the nearest primitive.

Plain colours per material are right only where the reference itself is flat. A texture has to survive a close look: no stretching, no visible seam, no blur where the owner will look.

The finished model:
- is in metres, stands on the ground at zero with its origin where the card says, and looks along the axis the project uses;
- has scale and rotation applied, normals outwards, no doubled vertices, no loose or hidden faces, no holes where none should be, no faces that flicker through each other;
- is within the limits of triangles, materials and textures;
- has clear names for objects, materials, bones and animations, and every part that moves is an object of its own or has a bone, with its pivot where it really turns;
- shades cleanly: no dark stains on flat faces, no broken edges;
- keeps its textures packed in the `.blend`, and has UVs wherever the engine needs them.

Use only what you have made yourself, what such a service has made for you or what the project already has. Take no models and textures from the web unless the owner told you to.

## Animate

Make every animation of the card as an action of its own with that name, at 24 or 30 frames per second unless the project says otherwise. What loops has to end exactly as it starts. Look at frames from the whole length of each: nothing may pass through anything else, slide on the ground or jump.

## Look at it as a stranger

Nobody may look at the model after you before it is in the project, so this check is yours. When you think it is ready, do not show it yet:

1. Run `match.py` on the finished `.blend`, correct what it finds and open its overlays. Then make `compare.jpg` and `compare-details.jpg` as described below and open them.
2. Write down for yourself, view by view and detail by detail, what differs: a rounded form that became a box, a part that hangs in the air instead of joining its neighbour, a gap where the sheet has something in it, a plain face where the sheet has plates, seams and steps, a thing that is missing, a colour or wear that is weaker.
3. Correct all of it in the geometry and the textures, the largest first, and render again.

Do this at least twice, and go on until a round finds nothing that somebody would see with the two pictures side by side. If the model still looks like a blockout of the sheet, it is not ready, however many steps you have done. What you could correct is never listed as a difference in the text; only what the project's code, the skeleton or the words of the task do not allow is.

## Show

Render with a neutral light and a plain background that the model stands out from:
- `turntable.mp4`: the model turns a full 360° in 6 to 8 seconds at an even speed, all of it in the frame, slightly from above; the last frame goes over into the first;
- `anim-<name>.mp4` for each animation, from the side it is seen best, a loop at least twice;
- `front.jpg`, `side.jpg`, `back.jpg`, `three-quarter.jpg` from the same side and height as the key art, which `match.py` names in degrees, and close-ups of the details the card names;
- `wireframe.jpg`: the mesh over the model;
- `compare.jpg`: the key art and the views of the model sheet, each next to your render from the same side;
- `compare-details.jpg`: the same for the details: the reference on the left, your render on the right, a row for each.

The owner opens all this in a browser, so keep it light:
- pictures: JPEG of quality 85, not PNG, exactly 1600 pixels on the longer side; `compare.jpg` and `compare-details.jpg` exactly 1600 wide;
- videos: exactly 1080×1080, MP4 with H.264 and yuv420p, constant rate factor 23 (`MEDIUM` in Blender), no sound. Blender leaves the index of a video at its end, and a browser has to load the file to find it: if `ffmpeg` is installed, move it to the front with `ffmpeg -i IN.mp4 -c copy -movflags +faststart OUT.mp4`.

Open every picture, and frames from every video, before anybody else sees them: no black frames, no missing textures, nothing cropped.

The files: `<name>.blend` with everything in it, the export the project uses (`.glb` if it does not say), and `match.txt` with the measurements of this version. Import the export into an empty Blender scene and check that the size, the materials and the animations have come through.

Write the version in Markdown, in the language of the description: the turn around it first, then the animations, the pictures, `compare.jpg` and `compare-details.jpg`, and the files; each shown as `![what it shows](PATH)` and each file as `[name](PATH)`. Then in a few lines: triangles, materials, textures, size in metres, the list of animations, and what differs from the references and why, with every line of `match.txt` about the model that is still OFF. If nothing differs, say nothing about it.

Upload with `domovoi model-version {{id}} --file - --attach PATH …`, the same paths as in the text. It can take minutes, so give the command the longest time limit you can. Then hand it on with `domovoi model-submit {{id}}`. If you came back to it after corrections, first say in a comment what has changed and what has not.

Do not put the model into the repository yet: that is done after the owner accepts it. If you cannot go on without the owner, ask with `domovoi comment {{id}} --question --file -` and finish without handing on.
