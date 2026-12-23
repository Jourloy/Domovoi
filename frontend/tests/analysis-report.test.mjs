import assert from "node:assert/strict";
import test from "node:test";
import {
	activityChart,
	assumedNote,
	closeness,
	closenessName,
	estimate,
	excerpt,
	gamePeaks,
	matchAxes,
	rankCompetitors,
	reportMarkdown,
	threshold,
} from "../lib/analysis-report.ts";

test("the summary keeps complete sentences, dates and decimal values", () => {
	const text = "By 12/18/2026 growth was 2.5%. Test a shift for 8–12 players. The rest comes later.";
	assert.equal(
		excerpt(text, 2),
		"By 12/18/2026 growth was 2.5%. Test a shift for 8–12 players."
	);
	assert.equal(excerpt(text), "By 12/18/2026 growth was 2.5%.");
	assert.match(excerpt("A very long text ".repeat(100)), /^.{1,220}…$/u);
});

test("the chart only compares explicit 30-day player peaks, never dates, votes or all-time records", () => {
	const competitors = [
		"Пик 30.04.2025 составил 5 642 игрока. Максимум за последние 30 дней — 51 игрок, 89,7% голосов.",
		"Средний онлайн за 30 дней — 88 игроков.",
		"За неделю пик составил 50 игроков.",
		"Максимум за последние 30 дней — 75% положительных голосов.",
		"Пик за 30 дней — 1 234 игрока.",
		"Пик за 30 дней — 9 игроков. Пик за 30 дней — 12 игроков.",
		"Пик за 30 дней — 2,5 тыс. игроков.",
	].map((signal, index) => ({name: String(index), signal}));
	assert.deepEqual(
		gamePeaks(competitors).map(row => [row.name, row.value]),
		[
			["4", 1234],
			["0", 51],
		]
	);
	const english = [
		"The peak on 04/30/2025 was 5,642 players. Peak over the last 30 days — 51 players, 89.7% of votes.",
		"Average for 30 days: 88 players.",
		"Maximum in the last 30 days: 75% positive votes.",
		"30-day peak: 1,234 concurrent players.",
		"Peak in the past 30 days was 9 players. 30-day peak: 12 players.",
		"30-day peak: 2.5K players.",
	].map((signal, index) => ({name: String(index), signal}));
	assert.deepEqual(gamePeaks(english).map(row => [row.name, row.value]), [["3", 1234], ["0", 51]]);
});

test("Markdown includes full findings, directions, original input and sources, without private download links", () => {
	const evidence = {
		title: "Game [demo]",
		detail: "Details of the check",
		url: "https://example.org/(demo)",
	};
	const direction = {
		title: "Shift",
		change: "Fewer players",
		reason: "Faster to build",
		risk: "Few roles",
		test: "Play it twice",
	};
	const report = {
		naming: {
			verdict: "similar",
			summary: "A similar name",
			scope: "Stores were checked",
			checks: [evidence],
			alternatives: "Other names",
			domains: [
				{
					domain: "demo.org",
					status: "registered",
					checkedAt: "2026-12-18T00:00:00Z",
					url: "https://example.org/whois",
				},
			],
		},
		market: {
			verdict: "moderate",
			summary: "There is demand",
			audience: "Friends",
			demand: "They play together",
			gap: "Not enough tasks",
			limits: "No sales data",
			signals: [{...evidence, detail: "A discussion among players"}],
			competitors: [
				{
					name: "Escape",
					overlap: "Also an office",
					price: "Free",
					signal: "Player counts are growing",
					weakness: "One level",
					url: "https://example.org/game",
				},
			],
		},
		strategy: {
			recommendation: "Test it. " + "All the details. ".repeat(50) + "The end.",
			confidence: "Low",
			firstStep: "Build a prototype",
			directions: [direction],
		},
	};
	const brief = {
		type: "game",
		name: "Office",
		domain: "demo",
		focus: "Roblox",
		idea: "An idea\n\nSecond part",
	};
	const attachments = [{fileName: "game.png", downloadUrl: "https://private.example.org/signed"}];
	const md = reportMarkdown({brief, report, attachments, date: "2026-12-18T01:00:00Z"});
	for (const value of [
		"# Office",
		"Similar names exist",
		"Moderate competition",
		"Taken",
		"demo.org",
		evidence.url,
		evidence.detail,
		report.naming.domains[0].url,
		report.naming.scope,
		report.naming.alternatives,
		report.naming.summary,
		report.market.summary,
		report.market.audience,
		report.market.demand,
		report.market.gap,
		report.market.limits,
		...Object.values(report.market.competitors[0]),
		report.market.signals[0].detail,
		...Object.values(direction),
		report.strategy.recommendation,
		report.strategy.firstStep,
		report.strategy.confidence,
		brief.idea,
		brief.focus,
		"game.png",
	])
		assert.ok(md.includes(value), value);
	assert.doesNotMatch(md, /private\.example|undefined|null/);
});

const date = "2026-12-18T03:00:00Z";
const source = {title: "Comparison", detail: "Facts about the market", url: "https://example.org/source"};
const model = {
	offer: "A calendar for two",
	unit: "License",
	currency: "USD",
	price: 2.3,
	unitCost: 2,
	fixedCosts: 0.9,
	sales: [0, 3, 10],
	assumptions: "Three sales at the author's price",
	sources: [{...source, url: "https://example.org/prices"}],
};
const option = {benefit: "Savings", drawback: "A long wait", cost: "Support"};
const landscape = {
	verdict: "unknown",
	summary: "Little data",
	demand: "Demand is seasonal",
	audience: "Beginners",
	gap: "No hints",
	limits: "One region",
	coverage: {scope: "The May catalog", examined: 2, total: null, url: "https://example.org/catalog"},
	signals: [source],
	competitors: [
		{
			name: "Planner",
			price: "Free",
			overlap: "Planning",
			signal: "Seasonality",
			weakness: "No sync",
			url: "https://example.org/plan",
			activity: null,
		},
	],
};
const opportunities = {
	recommendation: "Start small",
	confidence: "Low for now",
	firstStep: "Launch a demo",
	directions: [
		{
			title: "Together",
			change: "A shared list",
			reason: "Easier to agree",
			risk: "Access rights",
			test: "Compare the time",
		},
	],
};
const marketBrief = {
	mode: "market",
	type: "app",
	topic: "Planners",
	platform: "App Store",
	focus: "No subscription",
};

test("market export includes every observation and review, with original axis numbers and measured zeros", () => {
	const reviews = Array.from({length: 8}, (_, i) => ({
		product: "Planner",
		url: "https://example.org/review/" + i,
		detail: "Review " + i,
		likes: i === 0 ? [1] : i === 7 ? [] : [2],
	}));
	const preferences = {
		method: "Recent reviews",
		axes: ["Speed", "Widgets"],
		reviews,
		pains: [{...source, title: "Hard to sign in"}],
	};
	const measured = {
		...landscape.competitors[0],
		name: "Calendar",
		activity: {metric: "Players", value: 0, period: "May", url: "https://example.org/online"},
	};
	const report = {
		landscape: {...landscape, competitors: [...landscape.competitors, measured]},
		preferences,
		opportunities,
	};
	const md = reportMarkdown({brief: marketBrief, report, date});
	for (const value of [
		marketBrief.topic,
		marketBrief.platform,
		marketBrief.focus,
		landscape.coverage.scope,
		landscape.coverage.url,
		source.detail,
		source.url,
		landscape.limits,
		"The full size of the market is unknown",
		"Players",
		"May",
		measured.activity.url,
		"Activity data is not available",
		preferences.method,
		preferences.pains[0].title,
		...reviews.flatMap(({detail, url}) => [detail, url]),
		...Object.values(opportunities.directions[0]),
		opportunities.firstStep,
	])
		assert.ok(md.includes(value), value);
	assert.match(md, /Players[^\n]*\b0\b/);
	assert.match(md, /Review 0[^#]*Speed/);
	assert.match(md, /Widgets[^\n]*6 of 8/);
	assert.doesNotMatch(md, /undefined|null|NaN/);
});

test("an empty market sample has no invented rating, activity or size", () => {
	const report = {
		landscape: {
			...landscape,
			coverage: {...landscape.coverage, examined: 0, total: 0},
			competitors: [],
			signals: [],
		},
		preferences: {method: "No reviews", reviews: [], axes: [], pains: []},
		opportunities,
	};
	const md = reportMarkdown({brief: marketBrief, report, date});
	assert.match(md, /0 of 0/);
	assert.match(md, /No reviews/);
	assert.doesNotMatch(md, /size of the market is unknown|NaN|undefined|null/);
});

test("decision export preserves the complete question, alternatives, impact, criteria and evidence", () => {
	const brief = {
		mode: "decision",
		type: "game",
		change: "Change the map? " + "Details. ".repeat(80),
		current: "There is one map now",
		focus: "The cost of a mistake",
		project: {
			name: "Island",
			description: "Co-op",
			state: "started",
			platforms: ["roblox"],
			engine: "roblox",
			languages: ["luau"],
		},
	};
	const impact = [
		{audience: "Newcomers", current: "Look for the entrance", proposed: "See a hint"},
		{audience: "Veterans", current: "Know the route", proposed: "Get a choice"},
	];
	const context = {
		baseline: "One route",
		goal: "Fewer dead ends",
		assumptions: "Nothing was measured",
		evidence: [source],
	};
	const comparison = {
		current: option,
		proposed: {benefit: "Variety", drawback: "Needs balancing", cost: "Two weeks"},
		impact,
	};
	const conclusion = {
		verdict: "test",
		recommendation: "Compare two versions",
		confidence: "Moderate",
		counterargument: "The map is memorable",
		experiment: "Offer both maps",
		adoptIf: "More people come back",
		stopIf: "Players leave",
	};
	const report = {context, comparison, conclusion};
	const md = reportMarkdown({
		brief,
		report,
		date,
		attachments: [{fileName: "world.png", downloadUrl: "https://private.example.org/signed"}],
	});
	for (const value of [
		brief.project.name,
		brief.project.description,
		"Roblox Studio",
		"Luau",
		brief.change,
		brief.current,
		brief.focus,
		context.baseline,
		context.goal,
		context.assumptions,
		source.detail,
		source.url,
		...Object.values(option),
		...Object.values(comparison.proposed),
		...impact.flatMap(Object.values),
		"Test first",
		...Object.values(conclusion).slice(1),
		"world.png",
	])
		assert.ok(md.includes(value), value);
	assert.doesNotMatch(md, /private\.example|undefined|null/);
});

test("sales scenarios include costs once, without rounding away losses or creating phantom profits", () => {
	const {scenarios, breakEven} = estimate(model);
	assert.equal(breakEven, 3);
	assert.deepEqual(
		scenarios.map(s => [s.volume, s.revenue, s.expenses, s.profit]),
		[
			[0, 0, 0.9, -0.9],
			[3, 6.9, 6.9, 0],
			[10, 23, 20.9, 2.1],
		]
	);
	assert.equal(estimate({...model, fixedCosts: 1}).breakEven, 4);
	assert.equal(estimate({...model, fixedCosts: 0}).breakEven, 0);
	assert.equal(estimate({...model, price: 2}).breakEven, null);
	assert.equal(estimate({...model, price: 1}).breakEven, null);
	assert.match(threshold(null), /will not make a profit/);
});

test("financial export names the niche, the inputs and the source, or says what is missing", () => {
	const highlights = {
		takeaway: "The conclusion in short",
		nextStep: "A quick test",
		confidence: "Not enough reviews",
	};
	const markdown = economics =>
		reportMarkdown({
			brief: marketBrief,
			report: {
				landscape,
				preferences: {method: "No reviews", reviews: [], axes: [], pains: []},
				opportunities: {...opportunities, economics, highlights},
			},
			date,
		});
	const md = markdown(model);
	for (const text of [
		model.offer,
		model.unit,
		model.currency,
		model.assumptions,
		model.sources[0].url,
		...Object.values(highlights),
	])
		assert.ok(md.includes(text), text);
	assert.match(md, /\| Base \| 3 \| 6.9 \| 6.9 \| 0 \|/);
	assert.match(md, /\| Cautious \| 0 \| 0 \| 0.9 \| -0.9 \|/);
	assert.match(md, /break even: 3/);
	const missing = markdown({missing: "Commissions are unknown"});
	assert.match(missing, /Commissions are unknown/);
	assert.doesNotMatch(missing, /\| Base|NaN|undefined/);
	assert.doesNotMatch(markdown(undefined), /Revenue|\| Base/);
});

test("market activity only compares matching metrics and periods, including zero online in a Steam scan", () => {
	const sample = (metric, period, value) => ({
		name: metric,
		signal: "Data",
		activity: {metric, period, value},
	});
	const competitors = [
		sample("Players online", "2026-12-18T12:01:00.000Z", 0),
		sample("Players online", "2026-12-17T12:01:00.000Z", 9),
		sample("Reviews", "2026-12-18T12:01:00.000Z", 5),
		{activity: null},
	];
	assert.equal(activityChart({competitors}), null);
	competitors.push(sample("Players online", "2026-12-18T12:01:01.000Z", 7));
	const chart = activityChart({competitors});
	assert.equal(chart.title, "Players online");
	const older = competitors.map(({activity, ...item}) => ({...item, activity: activity && {...activity, metric: "Игроков онлайн"}}));
	assert.equal(activityChart({competitors: older}).rows.length, 3);
	assert.deepEqual(
		chart.rows.map(row => row.value),
		[7, 0]
	);
});

test("competitors are ranked by the known axes, those without a rating stay at the end in their order", () => {
	const match = (audience, need, offer, price) => ({audience, need, offer, price, same: "A", difference: "B"});
	assert.equal(closeness(match(2, 2, 2, null)), 1);
	assert.equal(closeness(match(2, null, null, null)), null);
	assert.equal(closeness(undefined), null);
	assert.equal(closenessName(null), null);
	assert.equal(closenessName(0), "Distant alternative");
	const items = [
		{name: "old"},
		{name: "far", match: match(0, 1, 0, 0)},
		{name: "unknown", match: match(2, null, null, null)},
		{name: "close", match: match(2, 2, 1, 1)},
		{name: "partly", match: match(1, 1, 1, null)},
	];
	assert.deepEqual(
		rankCompetitors(items).map(({item, close}) => [item.name, closenessName(close)]),
		[
			["close", "Close competitor"],
			["partly", "Partly similar"],
			["far", "Distant alternative"],
			["old", null],
			["unknown", null],
		]
	);
	assert.deepEqual(
		matchAxes(match(0, 1, 2, null), "game").map(({label, text}) => `${label} ${text}`),
		["Audience Different", "Genre Partial", "Mechanics Same", "Price Unknown"]
	);
	assert.equal(matchAxes(match(0, 1, 2, null), "app")[2].label, "Solution");
});

test("an estimate says which inputs the agent assumed", () => {
	assert.equal(assumedNote(model), null);
	assert.equal(assumedNote({...model, assumed: []}), null);
	assert.match(assumedNote({...model, assumed: ["price", "sales"]}), /assumed the price and the sales volume\.$/);
});
