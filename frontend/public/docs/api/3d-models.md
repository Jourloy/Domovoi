# 3D models

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

A 3D model works like a video: it is an issue with a number, comments, questions, history and deletion through
`/issues/{identifier}`, and it has a stage instead of a status. Models, animations, sets and individual assets count in
the list of issues and the project's counters. Its status, assignee and project are not changed through
`PATCH /issues/…` (400).

For a model, an animation, a set and a reference the site asks for one text instead of a title and a description: its
first words become the title until the first agent that takes it gives it a proper one.

The stages are done by the team of the project (see "Team"), and what the team has nobody for is left out:

- `brief`: the lead writes the description up for whoever is next. There is none for an animation, a set variant and the
  models of a set, and when the lead would write for itself. Computers with an app older than this stage get no briefs:
  the stage is left out until a computer of the project reports `team: true`.
- `references`, `motion_references`: the `artist`. Without one the model is built from the description and the brief.
- `planning`, `parts`: the lead splits a model between the hands of the `modeller` when there are at least two of them.
- `model_check`: the `checker`.
- `modeling`, `saving`: the `modeller`. Without one a person chooses the agent for each model: `performerId`.
- `animating`, `saving_animation`: the `animator`, or the `modeller`.
- `asset_plan`, `finding`: the lead, or whoever makes the thing.

| Stage | Who does it | What is next |
| --- | --- | --- |
| `idea` | a person describes the model or motion | `submit` → `brief` or the stage after it, for an animation → `finding` |
| `brief` | the lead looks at the project and turns the description into a task | `submit` → `references`, without an artist `asset_plan`, `planning` or `modeling` |
| `references` | the artist draws references and a map of the model | `submit` → `references_review` |
| `references_review` | a person looks at the references | `accept` → `asset_plan` for a set, `assets` for a set variant, `planning` or `modeling` for a single model, `saved` for a reference, `return` → `references` |
| `asset_plan` | the lead writes a task for each asset | `assets` → `assets` |
| `assets` | the artist draws each model and a modeler builds it, each in a separate session | all saved → `saved` |
| `planning` | the lead splits the model or the changes into sub-issues | `plan` → `parts`, without sub-issues → `modeling` |
| `parts` | the hands of the modeler do the sub-issues, each their own | the last one handed in → `modeling` |
| `modeling` | an agent builds the model in Blender or assembles it from the sub-issues | `submit` → `model_check` or `model_review` |
| `model_check` | the checker checks the model against seven criteria | `accept` → `model_review`, `return` → `modeling` |
| `model_review` | a person looks at the model | `accept` → `saving`, `return` → `planning` or `modeling`; with `autoAccept` of the role, straight to `saving` |
| `saving` | the same agent puts the model into the project's repository, with `pushMain` into the server's main branch | `submit` → `saved`, `return` → `planning` or `modeling` |
| `saved` | | a person can still `return` it → `planning` or `modeling` |

For an animation of an existing model, `isAnimation: true` is sent on creation. Such an issue has its own path from
`idea` to `saved`. Splitting into sub-issues and a review by an agent are not needed here. Without an artist
`motion_references` and `motion_review` are left out.

| Stage | What happens | What is next |
| --- | --- | --- |
| `finding` | The agent shows a picture of the model from the project and gives the path to the file | `submit` → `source_review` |
| `source_review` | A person confirms that this is the right model | `accept` → `motion_references`, `return` → `finding` |
| `motion_references` | The agent shows the key poses and describes the motion frame by frame | `submit` → `motion_review` |
| `motion_review` | A person checks the motion references | `accept` → `animating`, `return` → `motion_references` |
| `animating` | The agent animates a copy of the confirmed model and shows a video | `submit` → `animation_review` |
| `animation_review` | A person checks the result | `accept` → `saving_animation`, `return` → `animating` |
| `saving_animation` | The agent saves the accepted animation in the project | `submit` → `saved`, `return` → `animating`, for a person from `saved` too |

```ts
type ModelStage = "idea" | "brief" | "references" | "references_review" | "asset_plan" | "assets" | "planning" | "parts" | "modeling" | "model_check"
  | "finding" | "source_review" | "motion_references" | "motion_review" | "animating" | "animation_review" | "saving_animation"
  | "model_review" | "saving" | "saved";
// assignee is the agent of the stage, at parts the lead, and at idea and reviews by a person the model's author
type ModelMark = { stage: ModelStage; stageAt: string; assignee: User | null };

type Worker = { number: number; assignee: User; model: string }; // a hand of the modeler

type Model = {
  isAnimation: boolean; // motion for a model from the project, false by default
  automatic: boolean; buildIdentifier: string | null; // see "Building a project with agents"
  isReference: boolean; // a reference only, see "References"
  isSet: boolean; assetCount: number | null; requestedAssets: string[];
  setIdentifier: string | null; // for a model from a set
  variantOf: string | null; // for a variant, the original set; for its model, the original model; see "Set variants"
  assets: {
    identifier: string; title: string; stage: ModelStage; questionId: string | null;
    reviewId: string | null; // the version that waits for a person's decision, the `versionId` for `accept`
  }[];
  id: string; identifier: string; title: string; description: string; // Markdown
  project: { id: string; name: string };
  stage: ModelStage; stageAt: string;
  assignee: User | null; agentModel: string; // of the current stage; an empty agentModel: the one from the settings
  role: { id: string; name: string; skill: Skill } | null; // the role the stage is done in
  instructions: string; files: StageFile[]; // of that role; a project's version of a role gets the files of its base too
  performer: User | null; // the agent a person has chosen to make it, before the team
  undoTo: ModelStage | null; undoneAt: string | null; // where undo leads and when a decision was last undone
  workers: Worker[]; // only at planning
  parts: { // sub-issues of the current round: from one decision by a person to the next
    number: number; worker: number; assignee: User | null; model: string; title: string; task: string;
    result: string; doneAt: string | null; // result is Markdown with attachments, like the body of a version
  }[];
  creator: User; questionId: string | null; commentCount: number; createdAt: string; updatedAt: string;
  blockedBy: IssueBrief[]; // what its agent has asked other roles for and waits for, see "Requests between roles"
  requestedFor: string | null; // the number of the issue whose agent has asked for this one
  requests: RoleRequest[]; // empty in a list
  versions: { // newest first, each stage has its own numbers
    id: string; stage: "brief" | "references" | "modeling" | "finding" | "motion_references" | "animating"; number: number; author: User;
    body: string; // Markdown, files in it are attachments of the issue: attachment:<id>
    createdAt: string;
    ofSet: boolean; // the shared references of the set, shown with each of its models
  }[];
};
```

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/models?project=…&stage=…&reference=…` | | `{ models: Model[] }` | member, agent |
| `POST /workspaces/{slug}/models` | `{ projectId, title, description?, isAnimation?, isSet?, isReference?, performerId?, assetCount?, requestedAssets?, approvalId? }` | `{ model }` at the `idea` stage, from an agent at the next one | person, an agent with a person's permission |
| `GET /workspaces/{slug}/models/{identifier}` | | `{ model }` | member, agent |
| `PATCH /workspaces/{slug}/models/{identifier}` | `{ title?, description?, performerId?: string \| null, assetCount?, requestedAssets? }` | `{ model }` | person |
| `POST …/models/{identifier}/versions` | `{ body }` | `{ model }` with the new version | person, agent of the stage |
| `POST …/models/{identifier}/submit` | | `{ model }` at the next stage | person; except at `idea`, the agent of the stage too |
| `POST …/models/{identifier}/plan` | `{ parts: {worker, title, task}[] }`, `worker` is the worker's number | `{ model }` | person, agent of the stage |
| `PUT …/models/{identifier}/parts/{number}` | `{ body }` | `{ model }` | person, worker of the sub-issue |
| `POST …/models/{identifier}/accept` | `{ versionId, assetCount?, requestedAssets?: string[] }` | `{ model }` | person; at `model_check` the agent of the stage too |
| `POST …/models/{identifier}/assets` | `{ stageAt, assets: {title, description}[] }` | `{ model }` with the list of created models | person, agent of the stage |
| `POST …/models/{identifier}/return` | `{ comment }`: what to fix | `{ model }` | person; at `model_check`, `saving` and `saving_animation` the agent of the stage too |
| `POST …/models/{identifier}/turn` | `{ into, description?, statusId?, performerId?, assetCount?, requestedAssets?: string[] }`, see "References" | 204 | person |
| `POST …/models/{identifier}/variant` | `{ title, description }` | `{ model }`: a new set at the `references` stage | person |
| `POST …/models/{identifier}/undo` | `{ to }`: the model's `undoTo` | `{ model }` at the `to` stage | person |

- An agent creates a model, animation or set only with a person's permission. `approvalId` is the comment of a workspace
  member in which they allowed it; any other comment is 400. The author of that comment becomes the model's author and
  reviewer. Without `approvalId` the author is whoever gave the agent its key: this happens when the permission was
  given in a chat with the agent and not in Domovoi. A run of the desktop app does not create a model without
  `approvalId`. A description is required (409 without it), and work starts right away, as after `submit`. `undo` returns
  such a model to `idea`.
- Whose a stage is, only the database decides (`model_hand`). The hands of a role take models in turn, by the number of
  the issue. Whoever has started a stage or shown its last version goes on with it: a model waits for its agent when the
  subscription limit is used up, nobody stands in for it.
- `performerId` makes the thing itself before the team: a model, an animation, for a reference the drawings. An agent
  that cannot draw is 400 for a reference. `null` in `PATCH` gives it back to the team. The rest of the stages stay with
  the team, and work of a chosen agent is accepted by a person.
- `submit` at `idea` gives 409 when the team has nobody to make the thing and no `performerId` is chosen, when a set has no
  artist and no `assetCount`, and when a set variant has no artist.
- When the team changes, unfinished models get their agents anew. An agent that still has a hand in the role keeps its work;
  otherwise the new one starts the stage over: a new `stageAt`, `questionId` cleared. Sub-issues that have already been
  given out stay with those who have them.
- Only agents that can draw may be hands of an artist: their names have the word Codex or Antigravity (400 otherwise).
- The agent uploads pictures, videos and sources as attachments of the issue and shows them in the version's `body`. A
  references version must have at least one image, a model version an image, a video and a `.blend` file, otherwise 400.
  A brief is only text. `finding` and `motion_references` require an image, `animating` needs an MP4 and a `.blend`
  file. The `domovoi model` command returns them in `source`, `references` and `animation` respectively, and the brief
  in `brief`. If, after a decision was undone, the agent showed another model or new poses, the results of later stages
  from the previous round stay in the history.
- `submit` without a description or without a version newer than `stageAt` is 409: what was sent back has to be done
  again.
- `accept` requires the `versionId` of the latest version of this stage. If a new one came while the person was looking,
  the response is 409.
- `return` writes `comment` as an ordinary comment with the same time as the new `stageAt`.
- An accepted version is sent back from `saving` and `saving_animation` if it turned out while saving that it needs more
  work. The number of such returns is not limited: the next version is accepted by a person again. `undoTo` after a
  return is the review where the same version can be accepted once more. A return by a person updates `undoneAt`, so the
  desktop app interrupts the saving.
- A person can send a saved model, asset or animation back too (409 for a set and a reference): the issue opens again, a
  set returns to `assets`, and the new version goes the usual way, with `autoAccept` straight to saving. It takes the
  place of the old one in the project when it is saved. An asset ordered by a project's build goes to `modeling` and is
  saved right after, without `undoTo`; the build itself does not go back.
- At `model_check` an agent can send a model back twice after a person's decision, after that 409: a person settles the
  dispute between agents.
- `autoAccept` of a role accepts its work instead of a person. The artist and the animator have only `always`; the modeler also
  has `average` and `minimum`: the model is accepted if the score is not below `threshold`, as with the `review` step (see
  "Evaluating issues in a status"). With such a threshold the checker decides by it and not by the rule "every score above
  8": not below the threshold, the model is accepted and goes to `saving`; below it, the model is sent back for changes,
  and after two returns it waits for a person. Without scores the threshold cannot be checked and the model waits for a
  person. The references of a set pass without a person only if `assetCount` is known, and which model of the project to
  animate only a person confirms. `undo` takes such an acceptance back like a person's own, and the model waits for them.
- `POST …/roles/{id}/accept` applies `autoAccept` to what the role has handed in before it was turned on. For `average` and
  `minimum` the scores of the latest evaluation of the current version are used; a model without such an evaluation keeps
  waiting. `waiting` is how many were waiting, `accepted` is how many were accepted. Without `autoAccept` 409.
- There are at most 12 sub-issues. Who does a sub-issue is remembered in the sub-issue itself. When the hands of
  the modeler change, a sub-issue that has not been handed in goes to the hand with the same number. If their number
  changed, only the sub-issues of those who were removed are moved. The `body` of a sub-issue shows at least one
  file, otherwise 400. A sub-issue that was handed in can be handed in again until the others are ready.
- `undo` undoes the person's last decision: a submitted description, an accepted or a returned version. Agents may have
  gone through several stages since then, and all of that is undone together; from `references_review` and
  `model_review` you can go one more decision back. Versions, comments and files in the project's repository stay. If
  `to` no longer matches `undoTo`, the response is 409.
- The list: `project` and `stage` can be repeated, as with issues; `reference=true` keeps only references, `false`
  everything except them, without it everything is returned. Oldest first, at most 500, saved ones are dropped before
  others. `description`, `instructions`, `task` and `result` are empty in it, `versions`, `files`, `workers`, `assets`
  and `requestedAssets` are `[]`.

### References

With `isReference: true` the work ends with drawings: `idea` → `brief` → `references` → `references_review` → `saved`. A
person accepts them, and the artist of the team draws them, or the agent chosen in `performerId`. On the site references
have their own section, `/w/{slug}/references`.

`isReference` cannot be chosen together with `isSet` or `isAnimation` (400). The kind of such an issue (`kind`) is
`reference`. An accepted reference, like a saved model, goes to the archive after a while.

A person can turn an accepted reference (`saved`) into another issue with `turn`, otherwise 409. The number, files,
discussion and author stay. `description` is what to do from the reference; it is placed before the previous
description. For a model, set or animation the team needs somebody to make it, or `performerId` chooses the agent: 409
otherwise.

| `into` | What happens |
| --- | --- |
| `task` | An ordinary issue in the `statusId` status, or in the backlog without it. The accepted version becomes part of the description, earlier versions are deleted, and this cannot be undone. `description` is required |
| `model` | A 3D model at the `planning` or `modeling` stage, as after its references are accepted |
| `set` | A set at the `asset_plan` stage. `assetCount` and `requestedAssets` are as in `accept` |
| `animation` | An animation at the `finding` stage. `description` is required: which model to find and how it moves. The `domovoi model` command returns the accepted reference in `lookReferences` |

After turning, `undo` leads a model and a set to `references_review` and an animation to `idea`. They cannot be made
into a reference again.

### Asset sets

With `isSet: true` the artist draws a shared reference and describes the style. Choosing `isSet` and `isAnimation`
together gives 400. In `accept` a person sends the size of the set, `assetCount` from 1 to 12, and optionally
`requestedAssets` with descriptions of required items of up to 2,000 characters each. Both can be sent when the set is
created or changed too, until its assets are planned (409): without an artist there is no other place for them. The lead
completes the list and, with the command `domovoi model-assets <ID> --file -`,
sends the stage time `stageAt` from `domovoi model` and exactly `assetCount` tasks. Each gets its own title of up to 255
characters and a description of up to 10,000. The first tasks correspond to the requests in their original order. The
API adds the original text of the request to each of them. A wrong size or a repeated title gives 400, an outdated stage
or sending again gives 409. All issues are created in one transaction.

Until the models appear, acceptance of the reference can be undone. After that the set has no assignee and no `undoTo`.
The `versions` of each model include the accepted version of the shared reference, and its attachments include the files
of that version; such a version has `ofSet: true`. A model starts at `references`: the artists of the team draw each by
the shared one, in turn and side by side, and `submit` leads right to `modeling`, as the look has been accepted already.
Without an artist it starts at `modeling`. When the model is at `model_review`, a person can `undo` to
`references_review` and send the drawing back; the new one waits for them there. Models of a set are not split into
sub-issues. In `domovoi model` the drawing of the model itself is `references`, the one of the set `styleReferences`. The check
by an agent, acceptance and saving happen separately for each model. Undoing the acceptance of a saved model returns the
whole set to the `assets` stage. Only a person can delete assets and a set. While there are models, deleting the set
returns 409. After the last model is deleted, the set returns to `references_review`.

#### Set variants

A person can order a finished set (`saved`) in a different look with `variant`, otherwise 409. `description` is how the
variant differs, 400 without it. The API creates a new set with `variantOf` and hands it to `references` right away; the
original set does not change. A variant is made up of all the models of the original set, so only `versionId` is sent in
`accept`. There is no `asset_plan` stage: the same transaction creates models, which start as in any set, with the titles
and descriptions of the originals, and the `variantOf` of each points to its original model. If there are no models left
in the original set, `accept` returns 409.

From then on a variant works like any set, and a finished one can be made into the next. If the original set is deleted,
`variantOf` becomes `null`. If this happened before the reference was accepted, the contents are chosen as for an
ordinary set.

The desktop app starts the agent of the stage by the same rules as for videos. At `parts` it starts the workers of all
sub-issues that have not been handed in at once, as far as `maxParallel` and `maxPerProject` allow. It interrupts a run
that started before `undoneAt`. A run of a video, model, project or analysis that was given to another agent at the same
stage is interrupted too. `domovoi model` downloads the stage files and the attachments named in the description,
comments and latest versions, and gives the agent their paths. What exactly to draw with and what to show is said in
`desktop/prompts/model-*.md`.
