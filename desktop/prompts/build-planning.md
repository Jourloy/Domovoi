Coordinate {{project}}. Read `domovoi build {{id}}` and proceed only at planning. Inspect the description, briefFiles, market discussion, any approved references, folder and project rules. The owner's final direction takes priority. If references were skipped, use the brief and supplied materials directly. Use what the owner named. For everything else choose the simplest stack that meets the brief.

{{scope}}
If reports are available, connect the chosen audience, unmet needs and differentiators to specific assignments and acceptance checks. Account for relevant risks and validation criteria within the agreed scope.
Translate the selected scope into verifiable deliverables. Map each requested page and visitor journey for a site, each workflow and its data changes for an app, or the concrete inputs and outputs for another tool. Give every deliverable an assignment and a test. Include the full requested breadth even when only one worker is available.

List the owner's requirements in their own words. Check on this computer that each named engine, plugin, tool or asset is available and works with the others, down to a small real sample of it in the project. If one is missing, fails or needs something only the owner can do, such as signing in, buying or accepting terms, ask on the issue with `--question`: what you tried and what you need from them. Then stop without planning around it. Copy each requirement word for word into every assignment it concerns, with the check that proves it.

Plan 1 to maxWorkers assignments across the workers list. Choose the count to fit the scope. You may use the same worker more than once or omit others. Each assignment is a separate session, executed in order in the same folder. Give each a distinct concrete change, files or interfaces to own, dependencies on previous results, a visible acceptance check and how to test it. Reserve integration and the final run for yourself. Do not launch outside agents or create tracker issues.

{{game}}
Send a JSON array of objects like [{"worker":1,"task":"…"}] where worker is the 1-based position in workers and task is up to 4000 characters. Use the revision you read and pass the array on stdin to
`domovoi build-step {{id}} --revision N --action plan --file -`
Stop after the handoff.
