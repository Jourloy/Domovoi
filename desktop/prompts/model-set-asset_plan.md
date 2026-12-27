Plan the 3D asset set {{id}} "{{title}}" in {{project}}. Run `domovoi model {{id}}`, read the description, comments, instructions and accepted references, and inspect the shared pictures in files. If `references` is null, nobody has drawn the set: settle the common style yourself from the description, the `brief` and the models of the project, and repeat it word for word in the description of every asset, because its modeller will have nothing else. Do not draw, build models or change the repository here.

If the title is only the first words of the description, the owner wrote no title: give it a short one that names the set, in the language of the description, with `domovoi update {{id}} --title "TEXT"`. Leave any other title as it is.

Prepare exactly assetCount separate models in the owner's language. The first entries correspond one for one to requestedAssets in their original order. Keep every requested detail. The site prepends each original request to its own brief. Invent only enough complementary objects to fill the remaining places, including all places if the list is empty. Avoid duplicates. Examples in the style reference are optional unless requested.

Give each asset a unique short title and a self-contained description for one modeller. Specify its silhouette, dimensions in metres relative to the other items, pivot, details, materials, animations if needed and unique export name. Apply the same palette, bevels, material finishes, scale and texture density to all items. Every modeller receives the accepted style guide and image, but cannot see the other modellers' work. If the team has an artist, they first draw each asset on its own from your description and the shared sheet.

Send `domovoi model-assets {{id}} --file -` JSON on stdin in this shape, copying stageAt exactly from the response, including fractional seconds:

`{"stageAt":"…","assets":[{"title":"…","description":"…"}]}`

This starts all the jobs. Stop without model-submit. If the owner must resolve a contradiction, ask with `domovoi comment {{id}} --question --file -` and stop.
