import assert from "node:assert/strict";
import test from "node:test";
import {
	analysisActivity,
	analysisGroups,
	analysisLength,
	analysisTextLimit,
	analysisFileLimit,
	decisionSteps,
	marketSteps,
	steps,
	analysisWait,
	readyAgents,
	domainLabel,
	validDomainLabel,
	ideaFromNiche,
	markets,
	preferencesByPopularity,
	projectFromIdea,
	profiles,
} from "../lib/analyses.ts";
import {api} from "../lib/api.ts";
import {projectTypeOrder} from "../lib/format.ts";

test("the suggested domain is one editable label, including for Russian names", () => {
	assert.equal(domainLabel("Городской Ёж!"), "gorodskoyyozh");
	assert.equal(domainLabel("Письма из чащи"), "pismaizchashchi");
	assert.equal(domainLabel(" -- Café-Box! -- "), "cafe-box");
	assert.equal(domainLabel("⭐"), "");
	assert.equal(domainLabel("a".repeat(62) + "-bar"), "a".repeat(62));
});

test("the list separates running, failed and finished reports and skips empty sections", () => {
	const items = ["done", "naming", "failed", "comparison", "done"].map((stage, id) => ({id, stage}));
	assert.deepEqual(
		analysisGroups(items).map(group => [group.key, group.items.map(item => item.id)]),
		[
			["running", [1, 3]],
			["failed", [2]],
			["done", [0, 4]],
		]
	);
	assert.deepEqual(analysisGroups(items.slice(0, 1)).map(group => group.title), ["Done"]);
	assert.deepEqual(analysisGroups([]), []);
});

test("an idea can skip domain checks or supply one valid label", () => {
	for (const label of ["", "a", "still-employed", "a".repeat(63)]) assert.ok(validDomainLabel(label));
	for (const label of ["-name", "name-", "name.com", "имя", "a b", "a".repeat(64)])
		assert.ok(!validDomainLabel(label));
});

const niche = {
	title: "Island for two",
	change: "Settle an island together",
	reason: "No server needed",
	risk: "The world is hard to sync",
	test: "Give the demo to ten couples",
};
const study = {
	id: "market",
	stage: "done",
	brief: {mode: "market", type: "game", topic: "Sandbox games", platform: "Steam", focus: "Up to $15"},
	sections: {opportunities: {directions: [{...niche, title: "Forest"}, niche]}},
};
const idea = {
	id: "idea",
	stage: "done",
	brief: {
		...ideaFromNiche(study, "1"),
		source: {marketId: "market", niche: 1, context: {platform: "Steam"}},
	},
	sections: {
		naming: {summary: "Matches found"},
		market: {audience: "Friends", gap: "Short sessions"},
		strategy: {recommendation: "Test the co-op", firstStep: "Build a prototype"},
	},
};

test("only the selected market niche seeds the idea, without changing the previous report", () => {
	const original = structuredClone(study);
	const brief = ideaFromNiche(study, "1");
	assert.equal(brief.name, niche.title);
	assert.equal(brief.type, "game");
	assert.equal(brief.domain, domainLabel(niche.title));
	assert.deepEqual(brief.source, {marketId: study.id, niche: 1});
	assert.equal(brief.focus, "Sandbox games · Steam\nUp to $15");
	for (const field of ["change", "reason", "risk", "test"])
		assert.ok(brief.idea.includes(niche[field]));
	assert.equal(ideaFromNiche(study, "0").name, "Forest");
	for (const value of ["", " 0", "1.0", "-1", "01", "2", "oops"])
		assert.equal(ideaFromNiche(study, value), null);
	assert.equal(ideaFromNiche(idea, "0"), null);
	assert.equal(ideaFromNiche({...study, stage: "failed"}, "0"), null);
	assert.deepEqual(study, original);
});

test("projects carry the edited idea, findings, known stores and links to both immutable reports", () => {
	const edited = {
		...idea,
		brief: {...idea.brief, name: "Island", domain: "island", idea: "New version"},
	};
	const draft = projectFromIdea(edited, "team");
	assert.equal(draft.analysisId, "idea");
	assert.equal(draft.marketId, "market");
	assert.equal(draft.name, "Island");
	assert.equal(draft.type, "game");
	assert.deepEqual(draft.platforms, ["steam"]);
	for (const text of [
		"New version",
		"Up to $15",
		"island",
		"Matches found",
		"Friends",
		"Short sessions",
		"Test the co-op",
		"Build a prototype",
		"/w/team/analysis/market#niche-1",
		"/w/team/analysis/idea",
	])
		assert.ok(draft.description.includes(text));
	assert.equal(projectFromIdea(study, "team"), null);
	assert.equal(projectFromIdea({...idea, stage: "market"}, "team"), null);
	assert.equal(projectFromIdea({...idea, sections: null}, "team"), null);
	for (const type of projectTypeOrder) {
		const brief = {...edited.brief, type, source: undefined, focus: "itch.io, Steam"};
		const standalone = projectFromIdea({...idea, brief}, "test");
		assert.equal(standalone.analysisId, "idea");
		assert.equal(standalone.marketId, undefined);
		assert.equal(standalone.type, type);
		assert.deepEqual(standalone.platforms, type === "game" ? ["steam", "itch"] : []);
		assert.doesNotMatch(standalone.description, /Market analysis/);
	}
});

test("an idea without a domain keeps the name check in the project description", () => {
	const brief = {...idea.brief, name: "STILL EMPLOYED", domain: ""};
	const draft = projectFromIdea({...idea, brief}, "team");
	assert.match(draft.description, /Name “STILL EMPLOYED”\*\* — Matches found/);
	assert.doesNotMatch(draft.description, /domain/);
});

test("long market findings stay intact in the idea form and still fit a project draft", () => {
	const long = "🌱".repeat(600);
	const draft = ideaFromNiche(
		{
			...study,
			brief: {...study.brief, focus: "a".repeat(500)},
			sections: {
				opportunities: {
					directions: [{title: long, change: long, reason: long, risk: long, test: long}],
				},
			},
		},
		"0"
	);
	assert.ok(draft.name.length <= 120 && draft.name.isWellFormed());
	assert.equal(draft.idea.split(long).length, 5);
	assert.ok(draft.idea.length > 4000 && draft.idea.isWellFormed());
	assert.ok(draft.idea.endsWith("Demand test: " + long));
	assert.equal(draft.focus, "Sandbox games · Steam\n" + "a".repeat(500));
	const project = projectFromIdea(
		{
			...idea,
			brief: draft,
			sections: {
				naming: {summary: long},
				market: {audience: long, gap: long},
				strategy: {recommendation: long, firstStep: long},
			},
		},
		"test"
	);
	assert.ok(project.name.length <= 80 && project.name.isWellFormed());
	assert.ok(project.description.length <= 10000 && project.description.isWellFormed());
	assert.ok(project.description.includes("/w/test/analysis/market#niche-0"));
	assert.ok(project.description.includes("First step"));
});

test("text from research cannot embed remote images or claim draft attachments", () => {
	const brief = {...idea.brief, idea: "![image](https://example.org/a) [file](attachment:abc)"};
	const draft = projectFromIdea({...idea, brief}, "test");
	assert.doesNotMatch(draft.description, /!\[image\]|attachment:abc/);
	assert.ok(draft.description.includes("[Idea analysis](/w/test/analysis/idea)"));
});

test("every project type has its own brief and research focus", () => {
	assert.deepEqual(Object.keys(profiles).sort(), [...projectTypeOrder].sort());
	assert.match(profiles.game.market, /player activity/);
	assert.match(profiles.site.market, /search results/);
	assert.match(profiles.app.market, /plans/);
});

test("research only needs a ready agent, even when the workspace has no projects", () => {
	const automation = {projects: [], agents: [{id: "a", enabled: true}]};
	const computer = {online: true, analyses: true, projects: [], agents: [{id: "a", installed: true}]};
	assert.equal(analysisWait({automation, computer}), null);
	assert.match(analysisWait({automation, computer}, "idea", true), /Update/);
	assert.match(analysisWait({automation, computer}, "idea", false, true), /Update/);
	assert.equal(
		analysisWait(
			{automation, computer: {...computer, analysisAttachments: true}},
			"idea",
			false,
			true
		),
		null
	);
	assert.equal(
		analysisWait({automation, computer: {...computer, optionalDomain: true}}, "idea", true),
		null
	);
	assert.match(analysisWait({automation, computer: null}), /Connect/);
	assert.match(analysisWait({automation, computer: {...computer, analyses: false}}), /Update/);
	assert.match(analysisWait({automation, computer: {...computer, online: false}}), /offline/);
	assert.match(analysisWait({automation, computer: {...computer, agents: []}}), /installed/);
	assert.match(analysisWait({automation: {...automation, paused: true}, computer}), /paused/);
});

test("a chosen agent needs a current app and has to be ready itself", () => {
	const automation = {
		projects: [],
		agents: [
			{id: "a", enabled: true},
			{id: "b", enabled: false},
		],
	};
	const agents = [
		{id: "a", installed: true},
		{id: "b", installed: true},
	];
	const computer = {online: true, analyses: true, projects: [], agents};
	assert.deepEqual(
		readyAgents({automation, computer}).map(agent => agent.id),
		["a"]
	);
	assert.match(analysisWait({automation, computer}, "idea", false, false, "a"), /Update/);
	const current = {...computer, analysisAgent: true};
	assert.equal(analysisWait({automation, computer: current}, "idea", false, false, "a"), null);
	assert.match(
		analysisWait({automation, computer: current}, "idea", false, false, "b"),
		/chosen agent is turned off/
	);
});

test("a report waits for the first agent back only when all of them are out of their limits", () => {
	const automation = {
		projects: [],
		agents: [
			{id: "a", enabled: true},
			{id: "b", enabled: true},
		],
	};
	const limit = hours => ({until: new Date(Date.now() + hours * 3_600_000).toISOString(), known: true});
	const wait = (a, b, agentId = null) =>
		analysisWait(
			{
				automation,
				computer: {
					online: true,
					analyses: true,
					analysisAgent: true,
					projects: [],
					agents: [
						{id: "a", installed: true, limit: a},
						{id: "b", installed: true, limit: b},
					],
				},
			},
			"idea",
			false,
			false,
			agentId
		);
	assert.equal(wait(limit(1), null), null);
	assert.match(wait(limit(1), null, "a"), /limit is used up\. The analysis is waiting/);
	assert.equal(wait(limit(1), null, "b"), null);
	assert.match(wait(limit(48), limit(1)), /for all agents/);
	assert.equal(wait(limit(48), limit(1)), wait(limit(1), limit(48)), "the first one back, in any order");
});

test("repeating a brief creates another workspace report without editing the first", async t => {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		calls.push([url, init.method ?? "GET", init.body && JSON.parse(init.body)]);
		return Response.json({id: String(calls.length)});
	});
	const brief = {name: "Summer", domain: "summer", idea: "Events", focus: "Boston", type: "site"};
	const first = await api.createAnalysis("studio", brief);
	await api.analysis("studio", first.id);
	await api.createAnalysis("studio", brief);
	await api.analyses("studio");
	const path = "/api/v1/workspaces/studio/analyses";
	assert.deepEqual(calls, [
		[path, "POST", brief],
		[path + "/1", "GET", undefined],
		[path, "POST", brief],
		[path, "GET", undefined],
	]);
});

test("each long field counts 20,000 Unicode characters and a full market focus survives reuse", () => {
	const focus = "🌍".repeat(20_000);
	assert.equal(analysisLength(" " + focus), analysisTextLimit);
	assert.ok(analysisLength(focus + "a") > analysisTextLimit);
	const draft = ideaFromNiche({...study, brief: {...study.brief, focus}}, "1");
	assert.equal(draft.focus, focus);
	assert.match(draft.idea, /Sandbox games · Steam/);
	assert.equal(analysisFileLimit, 10);
});

test("long analysis text and completed files travel together and deletion targets only this report", async t => {
	const brief = {
		type: "app",
		name: "Archive",
		idea: "🌍".repeat(20_000),
		focus: "z".repeat(6000),
	};
	const attachmentIds = ["photo", "video", "text"];
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		calls.push([url, init.method, init.body && JSON.parse(init.body)]);
		return init.method === "POST" ? Response.json({id: "one"}) : new Response(null, {status: 204});
	});
	const {id} = await api.createAnalysis("team", brief, attachmentIds);
	await api.deleteAnalysis("team", id);
	const path = "/api/v1/workspaces/team/analyses";
	assert.deepEqual(calls, [
		[path, "POST", {...brief, attachmentIds}],
		[path + "/one", "DELETE", undefined],
	]);
});

test("markets need only a direction, and use the updated tray even without a project", async t => {
	const automation = {projects: [], agents: [{id: "a", enabled: true}]};
	const computer = {online: true, analyses: true, projects: [], agents: [{id: "a", installed: true}]};
	assert.match(analysisWait({automation, computer}, "market"), /Update/);
	assert.equal(
		analysisWait({automation, computer: {...computer, marketAnalysis: true}}, "market"),
		null
	);
	const brief = {mode: "market", type: "game", topic: "Indie games", platform: "", focus: ""};
	t.mock.method(globalThis, "fetch", async (url, init) => {
		assert.equal(url, "/api/v1/workspaces/studio/analyses");
		assert.deepEqual(JSON.parse(init.body), brief);
		return Response.json({id: "market-1"});
	});
	assert.deepEqual(await api.createAnalysis("studio", brief), {id: "market-1"});
	assert.deepEqual(Object.keys(markets).sort(), [...projectTypeOrder].sort());
	assert.ok(markets.game.platforms.includes("Steam"));
	assert.ok(markets.app.platforms.includes("Google Play"));
	assert.match(markets.site.metrics, /search results/);
});

test("a decision uses the selected project and needs a compatible tray, without folder access", async t => {
	const automation = {projects: [], agents: [{id: "a", enabled: true}]};
	const computer = {
		online: true,
		analyses: true,
		marketAnalysis: true,
		projects: [],
		agents: [{id: "a", installed: true}],
	};
	assert.match(analysisWait({automation, computer}, "decision"), /Update/);
	assert.equal(
		analysisWait({automation, computer: {...computer, decisionAnalysis: true}}, "decision"),
		null
	);
	const brief = {
		mode: "decision",
		projectId: "rugs",
		current: "The world is generated from a seed",
		change: "Keep a single map?",
		focus: "Replays",
	};
	t.mock.method(globalThis, "fetch", async (url, init) => {
		assert.equal(url, "/api/v1/workspaces/studio/analyses");
		assert.equal(init.method, "POST");
		assert.deepEqual(JSON.parse(init.body), brief);
		return Response.json({id: "decision-1"});
	});
	assert.deepEqual(await api.createAnalysis("studio", brief), {id: "decision-1"});
	const report = {stage: "done", brief, sections: {conclusion: {verdict: "test"}}};
	assert.equal(projectFromIdea(report, "studio"), null);
	assert.equal(ideaFromNiche(report, "0"), null);
});

test("each radar axis counts praise once per review and includes critical reviews in the denominator", () => {
	const reviews = [{likes: [2, 3, 4, 5, 6]}, {likes: [1, 2, 3]}, {likes: [2]}, {likes: []}];
	const axes = ["Price", "Co-op", "Music", "Maps", "Graphics", "Story"];
	const ranked = preferencesByPopularity({axes, reviews});
	assert.deepEqual(
		ranked.map(row => row.share),
		[0.75, 0.5, 0.25, 0.25, 0.25, 0.25]
	);
	assert.equal(ranked[0].label, "Co-op");
	assert.deepEqual(ranked[0].hits, reviews.slice(0, 3));
	assert.equal(ranked[2].label, "Price");
	assert.deepEqual(preferencesByPopularity({axes: [], reviews: []}), []);
	assert.equal(preferencesByPopularity({axes: ["Price"], reviews: [{likes: [1]}]}).length, 1);
});

test("the analysis scene represents the claimed stage and stops in the queue or at a final status", () => {
	for (const phases of [steps, marketSteps, decisionSteps]) {
		for (const stage of Object.keys(phases)) {
			assert.equal(analysisActivity({stage, agentId: null}), null);
			const activity = analysisActivity({stage, agentId: "a"});
			assert.equal(activity.agentId, "a");
			assert.ok(activity.text.length > 0);
		}
	}
	const naming = {stage: "naming", agentId: "a"};
	assert.match(analysisActivity(naming).text, /domains/);
	assert.equal(analysisActivity(naming, true).text, "is checking the name");
	assert.match(analysisActivity({stage: "preferences", agentId: "a"}).text, /reviews/);
	assert.equal(analysisActivity({stage: "opportunities", agentId: "b"}).stage, "planning");
	for (const stage of ["done", "failed"]) assert.equal(analysisActivity({stage, agentId: "a"}), null);
});
