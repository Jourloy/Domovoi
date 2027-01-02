# Evaluator

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

The tray app runs the chosen agent in a separate session for each criterion. The sessions do not see each other's
scores. Each run counts towards the daily limit and the limits on parallel work.
The API returns the constant criteria in `GET …/automation`. Their order and descriptions are set in
[`criteria.json`](https://raw.githubusercontent.com/Jourloy/Domovoi/main/backend/src/criteria.json).

| Kind | When | Criteria |
| --- | --- | --- |
| `model` | `model_check` | Silhouette and proportions, shape of details, materials and textures, geometry, assembly and motion, import readiness, brief fulfilled |
| `video` | `brief_review` | Fit with the idea, opening and development, accuracy, timing and platforms, ready to shoot |
| `video_check` | `video_check` | Match with the brief, editing and pace, picture and captions, sound, format and export |
| `build` | `review` of a build | Completeness, main journey, appearance, controls and accessibility, robustness, technical readiness |
| `project` | A separate issue | Without a description: main journey, completeness, appearance, ease of use, robustness, speed, technical state. With a description the first run picks 3 to 8 criteria of its own. A separate agent checks each criterion |
| `review` | An ordinary issue in an evaluation status (`review` in "How agents work") | As for `project` with a description, but the criteria follow what the issue asked for, and only what was done for it is checked |

To evaluate a project, pass `evaluateProject: true`, `projectId` and the `assigneeId` of an active agent when creating
the issue. The API picks the agent's work status itself. The kind of an issue cannot be changed after it is created.
In the CLI this is `domovoi create --evaluate-project`, in the local MCP `evaluate_project`, in the server's
`save_issue` `evaluateProject`.

The assigned agent sends the result to `POST /workspaces/{slug}/issues/{identifier}/evaluation`.

```ts
type Criteria = Record<"model" | "video" | "video_check" | "build" | "project", { name: string; check: string }[]>;
type Evaluation = {
  kind: "model" | "video" | "video_check" | "build" | "project" | "review";
  updatedAt: string; // when the issue was last changed before the evaluation started
  scores: { name: string; score: number; reason: string }[];
};
```

For `project` the API also accepts 3 to 8 criteria of the agent's own: earlier apps always pick them themselves.

The full list is required, in the order of the criteria, with one integer score from 0 to 10 and a short explanation of
up to 500 characters for each. Names are unique, up to 80 characters. If the issue has changed meanwhile, the API
answers 409. Saving the report in the discussion and moving to the next stage happen together. The response `{ passed:
boolean }` is positive only if **every** score is above 8. The average score is for reference. For `review` the
threshold of the checker decides, see below; for `model` the `autoAccept` threshold of the modeler, if it is set (see
"3D models"); such a report also holds `threshold` and `rule`.

The comment keeps the original Markdown in `body`, and in `report` the kind of check, the scores with explanations
and, if there is one, a `note`. For old reports and after the comment is edited, `report` is
`null`. In an issue that evaluates a project, the `scores` field contains only the numbers from the latest report,
if it has a `report`. In all other cases `scores` is `null`.

With a low score the work goes back to be redone. After two returns of a model the decision passes to a person. After
three returns of a brief or a finished video, or two returns of a build, the agent answers the next low score with a
question and waits for a person's decision. Returns are counted separately for the brief and for the finished video. A
separate issue that evaluates a project ends with any result and starts no fixes.

The API also stores the scores of project evaluations apart from the report: the issue goes to the archive and is later
deleted, yet the next evaluation can still be compared with it. `GET
/workspaces/{slug}/projects/{projectId}/assessments` gives people the last 50 evaluations, newest first:

```ts
type Assessments = {
  criteria: string[]; // names of the constant criteria: evaluations by them can be compared
  assessments: {
    id: string; createdAt: string;
    identifier: string | null; title: string | null; // null: the issue is deleted
    scores: { name: string; score: number; reason: string }[];
  }[];
};
```

### Evaluating issues in a status

The checker of the team (see "Team") gets every ordinary issue (`kind: "task"`) from the status of the path step `review`
in the agents' projects. Videos, 3D models, builds, goals and issues that evaluate a project are not evaluated this way.
The checker first picks 3 to 8 criteria, then each criterion gets a score in a separate session, as for `project`. Only
the checker of the issue's project sends the result, and only while the issue is in the status of this step (otherwise
409). Without a checker nobody takes issues from there, and a person looks at them.

The `autoAccept` of the checker's role decides what goes back: with `average` the average score, rounded to one decimal
place, is compared with the threshold, with `minimum` every score is. Below the threshold means that the average score
is below it or, with `minimum`, that at least one score is.

- `autoAccept: null`: `passed: true`, the issue moves to the step's `toId`;
- not below the threshold: the same;
- below the threshold: the work goes back to the step's `returnId`. The issue's counter of returns grows by one;
- below the threshold, but the issue has already been returned three times: the report is posted as a question, and the
  issue stays in the evaluation status and waits for a person's decision.

The `report` of such a report also contains `threshold: number | null`, the threshold the scores were compared with, and
`rule: "average" | "minimum" | null`, the rule of this threshold (`null` when there is no threshold).
