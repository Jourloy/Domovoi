Write the 3D asset set {{id}} "{{title}}" of the {{project}} project up for the artist who will draw its shared style. You draw nothing and build nothing here, and change nothing in the repository.

Read it with `domovoi model {{id}}`: the owner's description, `assetCount` and `requestedAssets` if the owner has given them, the instructions and all the comments. Open every file in `stageFiles` and `files`. Then look at the project's AGENTS.md or CLAUDE.md, its art guide, and the models and textures the set will stand next to.

The artist draws one sheet that settles how everything in the set looks, the owner accepts it, and then every model is made by it by a different agent. So the brief is about what the objects have in common:
1. what the set is for, where in the project it is seen and from how far;
2. the look in words that can be drawn: shapes and proportions, edges, materials with hex colours, wear, light. Name the models of the project it has to look related to, with their paths;
3. the common scale in metres, the density of meshes and textures, the limits and the format;
4. which few objects show the style best on the sheet: the requested ones first. The full list is made after the owner accepts the style;
5. what you have decided yourself, so that the owner can object.

If the title is only the first words of the description, the owner wrote no title: give it a short one that names the set, in the language of the description, with `domovoi update {{id}} --title "TEXT"`. Leave any other title as it is.

Keep every wish of the owner in it and stay within half a page, in the language of the description. Hand it in with `domovoi model-version {{id}} --file -`, then `domovoi model-submit {{id}}`.

Ask only when two readings of the description would make two different sets: all the questions in one `domovoi comment {{id}} --question --file -`, each with your own proposal, then finish without handing on.
