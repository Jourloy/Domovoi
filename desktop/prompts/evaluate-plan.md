Design an assessment for {{project}} based on {{id}} "{{title}}".
{{context}}

Choose 3 to 8 distinct, independently verifiable criteria, proportional to the scope. Respect the owner's focus. For a whole project, cover the actual primary user outcome and the main risks specific to this product. For instance, a game may require playing a level or match through to its result in the requested mode, a site may require checking a mobile purchase flow. Use only relevant checks. Specify the concrete evidence to inspect and what success looks like. Do not predict or assign scores.

Return a JSON array of objects like {"name":"Short criterion","check":"A concrete check and acceptance condition"}. Each name must be unique and at most 80 characters. Each check must be at most 500 characters.
