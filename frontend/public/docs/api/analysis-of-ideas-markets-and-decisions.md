# Analysis of ideas, markets and decisions

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

Ideas and markets need no project. A decision is analyzed for a project in the current workspace. Every request creates
a separate report. A finished report and its input cannot be changed. Events come through the common stream of changes.

The paths below start with `/workspaces/{slug}/analyses`.

| Who | Request | Result |
| --- | --- | --- |
| A person | `POST` with `Brief & {attachmentIds?: string[]; agentId?: string}` | `{id}` of the new request |
| A person | `GET` | `{analyses: Summary[]}`, newest first |
| A person | `GET /{id}` | `Summary & {brief: Brief, sections: Sections or null, attachments: Attachment[]}`. The sections open all together at `done` |
| A person | `PUT /{id}/agent` with `{agentId: string or null}` | The report, as in `GET /{id}`. `null` — any enabled agent. The API no longer accepts an attempt that another agent has started, a `failed` report goes on from the stage where it stopped. For a finished report — 409 |
| A person | `DELETE /{id}` | 204, deletes the request at any stage together with its sections, attachments and runs |
| An agent | `POST /missing` with an array of UUIDs from the local history and active runs | An array of those UUIDs that are no longer in the workspace |
| An agent | `GET /queue?market=true&decision=true&optionalDomain=true&attachments=true&agents=true` | `{jobs: {id, stage, attempt, agentId}[]}`, the available stages in the order they came in, the first attempt is 0 |
| An enabled agent | `POST /{id}/claim` with `{stage}` | `{claim, brief, sections, attachments}` with the UUID of the attempt and the sections collected so far |
| The same agent | `POST /{id}/result` with `{stage, claim, result, later?}` | 204, for someone else's or an expired attempt — 409. `result: null` — the attempt failed; with `later: true` it does not count: the agent cannot work now, for example it has used up its subscription limit |

```ts
type ProductType = "game" | "site" | "app" | "other";
type Brief =
  | {name: string; type: ProductType; idea: string; focus: string; domain?: string; source?: {marketId: string; niche: number}}
  | {mode: "market"; type: ProductType; topic: string; platform?: string; focus?: string}
  | {mode: "decision"; projectId: string; change: string; current?: string; focus?: string};
type Summary = {
  name: string; type: ProductType; mode: "idea" | "market" | "decision"; focus: string | null;
  id: string; createdAt: string; finishedAt: string | null; agentId: string | null; assigneeId: string | null;
  stage: "naming" | "market" | "strategy" | "landscape" | "preferences" | "opportunities"
    | "context" | "comparison" | "conclusion" | "done" | "failed";
  deletesAt: string | null; // archived reports only: when it will be deleted, see "Archive"
};
type Evidence = {title: string; detail: string; url: string};
type Highlights = {takeaway: string; nextStep: string; confidence: string};
type Economics = {missing: string} | {
  offer: string; unit: string; currency: string; price: number; unitCost: number; fixedCosts: number;
  sales: [number, number, number]; assumptions: string; sources: Evidence[];
  assumed?: ("price" | "unitCost" | "fixedCosts" | "sales")[];
};
type Level = 0 | 1 | 2 | null;
type Match = {audience: Level; need: Level; offer: Level; price: Level; same: string; difference: string};
type IdeaReport = {
  naming: {
    verdict: "collision" | "similar" | "clear" | "unknown";
    summary: string; scope: string; checks: Evidence[]; alternatives: string;
    domains: {domain: string; status: "registered" | "missing" | "unknown"; url: string; checkedAt: string}[];
  };
  market: {
    verdict: "crowded" | "moderate" | "sparse" | "unknown";
    summary: string; audience: string; demand: string; gap: string; limits: string; signals: Evidence[];
    competitors: {
      name: string; overlap: string; price: string; signal: string; weakness: string; url: string; match?: Match;
    }[];
  };
  strategy: {
    highlights?: Highlights; economics?: Economics;
    recommendation: string; confidence: string; firstStep: string;
    directions: {title: string; change: string; reason: string; risk: string; test: string}[];
  };
};
type MarketReport = {
  landscape: Omit<IdeaReport["market"], "competitors"> & {
    coverage: {scope: string; total: number | null; examined: number; url: string | null};
    competitors: (IdeaReport["market"]["competitors"][number] & {
      activity: {metric: string; value: number; period: string; url: string} | null;
    })[];
  };
  preferences: {
    method: string; axes: string[]; pains: Evidence[];
    reviews: {product: string; detail: string; url: string; likes: number[]}[];
  };
  opportunities: IdeaReport["strategy"];
};
type DecisionOption = {benefit: string; drawback: string; cost: string};
type DecisionReport = {
  context: {baseline: string; goal: string; assumptions: string; evidence: Evidence[]};
  comparison: {
    current: DecisionOption; proposed: DecisionOption;
    impact: {audience: string; current: string; proposed: string}[];
  };
  conclusion: {
    highlights?: Highlights;
    verdict: "keep" | "change" | "test"; recommendation: string; confidence: string;
    counterargument: string; experiment: string; adoptIf: string; stopIf: string;
  };
};
type Sections = IdeaReport | MarketReport | DecisionReport;
```

In the last section the agent passes short conclusions in `highlights`. For an idea or a chosen niche it also passes
`economics` for the first 12 months after launch. Old versions may leave out both fields. The calculation is always
needed: if the author gave no price, budget or sales plan and there are no sources, the agent makes a reasoned
assumption and lists such fields in `assumed`. The variant `{missing}` comes only from old versions of the app.

In the analysis of an idea a competitor may have `match`: how close it is to the idea in audience (`audience`), job or
genre (`need`), solution or mechanics (`offer`) and price (`price`). 2 — the same, 1 — partly the same, 0 — different,
`null` — unknown. `same` is what they have in common, `difference` is how the idea differs. Old versions leave the field
out.

The calculation takes one currency (three capital Latin letters), a price per unit above zero, variable costs per unit
and fixed costs per year including the launch. Costs cannot be negative. Amounts have up to two decimal places. `sales`
takes three whole non-negative sales volumes in ascending order. The agent explains its assumptions and gives up to 20
sources. If the author gave all the data, the list of sources may be empty. The site counts revenue as the price
multiplied by the volume. For profit before tax, the fixed costs and the variable costs of all sales are subtracted from
revenue.

Each of the fields `idea`, `change`, `current` and `focus` takes up to 20,000 characters after trimming whitespace at
the ends. The limit applies to each field separately. One character is one Unicode code point.

Before creating a report, upload up to 10 files of any format, up to 500 MB each, through
`POST /workspaces/{slug}/attachments` and `complete` (see "Attachments"). Pass their UUIDs in `attachmentIds`. In one
transaction the API creates the analysis and attaches only the author's completed drafts in this workspace. If a file is
unavailable, already attached or listed twice, the whole request is rejected with 400. For a repeated analysis the files
are uploaded again.

The agent for an analysis is chosen in `agentId`: it must be an active agent of the workspace, otherwise 400. Without it
any enabled agent takes each stage. With it only the chosen agent takes all the stages, the others get 409 on `claim`.
`Summary.assigneeId` is the chosen agent, `agentId` is the one working on the current stage. An app that supports the
choice reports `analysisAgent: true` in `PUT /computer` and adds `agents=true` to the queue request. Without this
parameter reports with a chosen agent do not get into the queue. In the queue `agentId` holds the chosen agent or
`null`.

For requests with files the app reports `analysisAttachments: true` in `PUT /computer` and adds `attachments=true` to
the queue request. On every run it downloads the attachments to a separate temporary folder and gives the agent local
paths. Signed links do not get into the prompt. After the run the app deletes the folder.

Deleting a report removes it from the queue. A late result gets 409, sending the history again does not bring the runs
back. Files are deleted through `removed_files`. When syncing, the app checks UUIDs through `/missing`, stops deleted
analyses and clears their history and logs. Linked projects and separate reports stay. A build loses its `analysisId`,
and an idea created from a deleted market analysis loses its `source` together with the snapshot of the niche.

Finished reports go to the archive on their own and are deleted from there with the same consequences as `DELETE`
("Archive"). They are not in `GET`, `GET /{id}` returns them.

A decision analysis requires the project id and the change (`change`). The description of the current option (`current`)
and the criteria for choosing (`focus`) are empty by default. On creation the API takes from the project `brief.type`
(`other` if the type is not set) and `brief.project` with the fields `name`, `description`, `state`, `platforms`,
`engine`, `framework`, `languages`. This snapshot is returned on reading and at every stage. In the history `name` is
the name of the project at the time of the launch, `focus` is the first 500 characters of the change. On a repeated
launch the site sends only the fields of the request. The API checks the project again and saves fresh data.

`context.evidence` takes verifiable examples with public links or an empty array, `comparison.impact` takes at least one
group of users or one situation. The options are compared by the same criteria. In `conclusion` the agent recommends
keeping the current option (`keep`), making the change (`change`) or testing it first (`test`). It gives the conditions
for adopting and for giving up. All three sections have a limit of 1,200 characters per text field and 20 entries per
array.

The stages go in the order of the report's fields. Without parameters the queue returns only ideas with a domain. The
flags `market=true` and `decision=true` add the market and decision modes independently. Support for them is marked in
`PUT /computer` with the fields `marketAnalysis: true` and `decisionAnalysis: true`. To get ideas without a domain as
well, the app passes `optionalDomain=true` in the queue request and reports support for it with `optionalDomain: true`
in `PUT /computer`.

A market needs a type and an area (`topic`, up to 120 characters). The platform (up to 120 characters) and the details
can be left out, the API returns empty strings. In the history `name` joins the area and the platform. The field `focus`
in the history returns the first 500 characters of the details for a market and `null` for ideas.

In a market overview `total` is the size of the catalog under the filters or `null`, `examined` is the number of
products studied. Up to 20 of them are shown as examples in the comparison. If the activity metric is unknown, pass
`activity: null`. For links to games in the Steam store the app asks Steam for the current number of players and
examples of reviews. `preferences` holds up to 60 separate reviews. The numbers of qualities in `likes` go from 1 to the
number of axes (up to 6), without repeats. Each quality must appear at least once. The share of praise is counted over
all reviews, including those with an empty `likes`.

When moving from a market to an idea, the site passes in `source` the id of the report and the index of the niche in
`opportunities.directions`, starting from zero. The API checks that the report is finished, is about the same type of
product and belongs to this workspace. In responses to reads and when a stage is handed to an agent,
`brief.source.context` holds the market area (`topic`), the platform (`platform`), the audience (`audience`), the unmet
need (`gap`) and the chosen niche (`direction`) from the source report. Edits in the form apply only to the new idea.

An idea needs a name of up to 120 characters and a description. The details can be left empty. The base of the domain
can be left out or passed as an empty string. Then the API returns `domain: ""`, and the app skips the requests to the
registries and passes `domains: []` in the `naming` section. If the base is given, it has 1–63 lowercase Latin letters,
digits or inner hyphens. Each stage passes its section of `Sections` in `result`. Without sources the only verdict
allowed for a name or a market is `unknown`. There must be at least two directions of development. If a domain is given,
the app adds RDAP and WHOIS answers to the check of the name. The absence of a record (`missing`) does not guarantee
that the domain can be registered. A stage is held for 45 minutes. After a failure the app sends `result: null`. After
two such attempts in a row the analysis ends with the status `failed`. If the connection is lost, the stage returns to
the queue when the time runs out. An app that supports analysis passes `analyses: true` in `PUT /computer`. For a run of
the kind `analysis` the fields `issue` and `running[]` hold the UUID of the report.
