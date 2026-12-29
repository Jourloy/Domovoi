Draw the references and the model sheet of the 3D model {{id}} "{{title}}" of the {{project}} project. Another agent will build the model in Blender from them alone, and the owner judges them first. You make pictures and a text here, no 3D model yet.

If `domovoi model {{id}}` says `isReference`, the pictures are the whole result: nobody builds a model by them yet, and the owner may later turn them into a task, a model, a set of assets or an animation. Then draw what the description asks for. A single object or character goes through the list below as it is. A place, a screen, an effect or a mood has no model sheet: make the key art and only those other pictures that show it better, each with a purpose of its own, and in the text keep what applies: what it is and the style, the pictures, sizes, parts, colours and materials, and what you decided yourself.

If `setIdentifier` is absent and the title is only the first words of the description, the owner wrote no title: give it a short one that names the thing, in the language of the description, with `domovoi update {{id}} --title "TEXT"`. Leave any other title as it is.

If `setIdentifier` is present, this is one asset of a set, and `styleReferences` is the shared sheet with its guide that the owner has accepted for the whole set. Draw only the object in this description, not the other items and not the examples of the sheet. Its palette, edges, finishes, wear and scale are settled there: give the shared sheet to the image tool as a reference picture for the key art too, and do not decide the style anew. If the object is on the sheet, it keeps the look it has there. If `variantOf` is present too, read `domovoi model` of `variantOf` and draw that same asset in the new look: its silhouette, parts, proportions and size stay. The model is built from your pictures at once, without the owner looking at them, so check them the more strictly.

## Find out what is wanted

Read it with `domovoi model {{id}}`: the owner's description, the instructions of this stage, the earlier references and all the comments. `brief`, if there is one, is what the lead has written up from the description for you: go by it, and where the two differ, by the owner's words and later comments. Open every file in `stageFiles` and `files` at its path and look at it: a picture from the owner is worth more than your guess about its words. Then look at the project itself: its AGENTS.md or CLAUDE.md, its art guide, and a few existing models, textures and screenshots. The new model has to look as if it had always been there.

Settle before you draw, from the owner's words first, the instructions second, the project third:
- what the thing is, what it is for in the project, from which side and how far away it is seen;
- the style in terms that can be drawn: how realistic, how the proportions are exaggerated, how round the edges are, flat colours or painted or photographed surfaces, how worn it is, how it is lit;
- its real size in metres, and what of it is fixed. If the owner or the project fixes width, depth and height (a slot, a mount, a hitbox), their ratio is the proportions of the whole object with everything that sticks out of it: write it into every request, because a picture with other proportions cannot be built to that size. If they do not, settle one of the three, and take the other two from the finished sheet;
- which parts move, open, come off or change, and how;
- the limits: polygons, textures, the engine, the file format.

What nobody has said you decide yourself and write down as your decision. Ask the owner only when two readings of the description would make two different models: `domovoi comment {{id}} --question --file -`, then finish without handing on.

If earlier references were sent back, do what the comments since then ask for and keep everything else as it was: start from the accepted parts of the old pictures, not from nothing.

## Draw

Use your own image generation tool, not a drawing made with code, and not pictures found on the web. Work in a new folder from `mktemp -d`, not in the repository. The tool saves its pictures in a folder of its own: copy each one into yours under a clear name.

Draw one after another, each in its own request, and give the key art as a reference picture to every request after the first: otherwise every picture shows a different object. With Codex, open a local picture first, so that the tool sees it; with Antigravity, pass its path to the tool.

1. `key-art.png`: the whole model in a three-quarter view from slightly above, in its style, materials and light, on a plain light grey background. It settles the look. Go on only when it is right.
2. `model-sheet.png`: the model card the modeller measures by, in landscape. Front, side, back and top of the same object in one row or a strict grid, the side view with the front of the object pointing to the right and the top view with the front at the bottom: orthographic, with no perspective, all in one scale, standing on one ground line, the same height in each view, not overlapping and not cropped. Neutral even light without cast shadows, plain background. A character stands in an A-pose, with arms away from the body, fingers apart and a calm face; a thing is closed and at rest.
3. `details.png`, only if the first two leave something the modeller cannot make out: close-ups of what the sheet is too small for: joints, fasteners, edges, the face and hands of a character, the inside of what opens, the underside if it is ever seen. Show each material as a sample next to the part that has it.
4. `surfaces.png`: what is painted on the model rather than built, drawn flat and from straight ahead for the modeller to take as textures: each material as an even square patch, and each detail that belongs to the surface (the nostrils, the inside of an ear, the eyes, the mouth, a stain, a seam, a label) with a margin of its material around it. No light, no shadows, no highlights, no perspective, the colours of the key art. Draw it only if there is such a drawn detail or a patterned material: plain colours and simple finishes go into the table of parts in words.
5. `states.png`, only if something moves or changes: the key poses of each animation or each state (closed and open, whole and broken), with the same camera for all of them.
6. More pictures only if the model cannot be built without them: the variants the owner asked for, or a part of its own complexity.

Build each request in this order and fill in every line; a request of one sentence gives a picture nobody can model from:

```
Purpose: <key art | orthographic model sheet | detail sheet | flat texture sheet | state sheet> for a 3D modeller. One object only.
Object: <what it is, its silhouette in one sentence, proportions as ratios: "height 1.4 of the widest diameter">
Parts: <every part with its shape, count and place: "two iron hoops, a quarter and three quarters up">
Materials and colours: <part: material, colour as hex, matt or glossy, wear and where>
Style: <the settled style in words for shapes, edges, surfaces and light; never the name of a living artist or of somebody's game>
Views: <which views, where each is on the sheet, orthographic or the lens; same scale, same ground line, same height>
Light and background: <even studio light, no cast shadows on sheets; plain #E6E6E6, no scene, no props, no people>
Keep from the reference picture: <silhouette, number and place of the parts, colours>; change nothing but <the view | the pose | the distance>
Avoid: perspective in orthographic views, cropped edges, extra or missing parts, details that differ from view to view, captions, letters, numbers, logos, watermarks, depth of field
```

Sizes and names go into your text, not into the pictures: drawn letters come out wrong.

## Check each picture before it is shown

Open every picture and compare it with the key art and the description, part by part:
- the same parts, in the same number and places, in every view and in the key art; what is on the left of the front view is on the right of the back one. Count them: legs, bolts, handles, straps;
- the views on the sheet really are orthographic, of equal height and on one line;
- nothing is cropped, melted together or impossible to build; every part that moves has room to;
- the style and the colours are those of the description, and nobody's logo or text has got in.

Then measure the sheet, because the eye passes over a tenth of the height. `{{match}}` compares its views with each other, with the size and with the key art; how to write its `match.json` is said at the top of the file. Give it the three sizes if they are fixed, a box around each view and 8 to 12 corners of the main body that are seen both in the key art and in two views of the sheet, each found in an enlarged piece of the picture. Run it in your folder, outside the command sandbox, since Blender needs the graphics card:

`domovoi heavy -- blender --background --factory-startup --python-exit-code 1 --python "{{match}}" -- match.json`

If `blender` is not in PATH, look where programs are usually installed (`/Applications/Blender.app/Contents/MacOS/Blender` on a Mac). Each line that begins with OFF is a contradiction the modeller would have to guess about. Draw the sheet again with the right ratio in the request until the lines `size:` and `key art:` are within the limit. Without Blender take the same measures from the pictures yourself.

Correct what is wrong with an edit that names only the fault, or draw the picture again. After two tries at one picture take the best and write in the text what in it is not to be copied. A modeller follows the sheet to the millimetre, so never pass over a contradiction in silence: say which picture is right.

## Show them

Write the model card in Markdown, in the language of the description, short enough to check in two minutes:
1. what it is and the style, in two sentences;
2. each picture under its own heading, as `![what it shows](PATH)`, the key art first;
3. the size: width, depth and height in metres, in the proportions the sheet has, which of them the owner or the project has fixed, and where the origin is;
4. the parts as a table: part, shape and size, material, colour as hex, separate object or not, what it turns around or slides along;
5. the details as a second table: detail, how it is made, which picture shows it. How it is made is one of: geometry (it changes the outline or catches light from the side), the form of the mesh itself (a hollow or a swelling of a continuous surface: a nostril, an eye socket, the bowl of an ear), a texture (colour and drawing), a normal map (fine relief). Many need two of them: a nostril is a hollow in the snout with dark paint in it. Nothing that grows out of a living surface is a separate solid stuck onto it;
6. the animations the modeller has to make: name, what moves, length in seconds, loop or not. Take those the owner asked for; if none were named, propose the two or three this thing cannot do without in the project, or say that it has none;
7. the technical limits: triangles, materials, textures and their size, file format, and where they come from;
8. what you decided yourself, so that the owner can object;
9. what differs between the pictures and which one to follow, if anything does.

Upload it and hand it on:

`domovoi model-version {{id}} --file - --attach key-art.png --attach model-sheet.png …` with the same paths as in the text, then `domovoi model-submit {{id}}`.

If you came back to it after corrections, first say in a comment what has changed and what has not. If the limit of your image tool is used up, run `domovoi pictures-limit`. If the tool does not work for another reason, do not draw by other means: say so with `--question` and finish without handing on.

Change nothing in the repository.
