import {
	decisionSteps,
	marketSteps,
	markets,
	modes,
	preferencesByPopularity,
	profiles,
	steps,
	type Analysis,
	type AnalysisBrief,
	type AnalysisReport,
	type DecisionReport,
	type Economics,
	type Evidence,
	type MarketReport,
	type Match,
	type SalesModel,
} from "./analyses";
import type {Attachment} from "./api";
import {formatDateTime, gamePlatformNames, projectStateNames, projectTypeNames} from "./format";
import {engineNames, frameworkNames, languageNames} from "./stack";

export const decisions = {
	keep: "Keep it as it is",
	change: "Make the change",
	test: "Test first",
};
export const verdicts = {
	collision: "Name already in use",
	similar: "Similar names exist",
	clear: "No matches found",
	unknown: "Not enough data",
	sparse: "Few direct competitors",
	moderate: "Moderate competition",
	crowded: "High competition",
};
export const registration = {
	registered: "Taken",
	missing: "No record",
	unknown: "Could not check",
};

const sentences = new Intl.Segmenter("en", {granularity: "sentence"});

export function excerpt(text: string, count = 1) {
	let result = "";
	for (const {segment} of sentences.segment(text.trim())) {
		if (result.length + segment.trimEnd().length > 220) {
			if (result) break;
			const start = Array.from(segment).slice(0, 219).join("");
			return (start.replace(/\s+\S*$/, "") || start) + "…";
		}
		result += segment;
		if (--count === 0) break;
	}
	return result.trim();
}

// Idea reports store activity as prose. Only compare a single explicit value with its period and unit.
export function gamePeaks(competitors: AnalysisReport["market"]["competitors"]) {
	const peaks = [
		/\b(?:(?:peak|maximum) (?:over|in|for) (?:the )?(?:last |past )?30 days|30-day (?:peak|maximum))(?::| —| –| was| of)? (\d{1,3}(?:[ ,]\d{3})+|\d+) (?:concurrent )?players?\b/gi,
		/(?:максимум|пик) за (?:последние )?30 дней (?:—|составил) (\d{1,3}(?: \d{3})+|\d+) (?:одновременны[хй] )?игрок(?:а|ов)?(?=[\s.,;)]|$)/gi,
	];
	return competitors
		.flatMap(({name, signal}) => {
			const text = signal.replace(/\s+/g, " ");
			const matches = peaks.flatMap(peak => Array.from(text.matchAll(peak)));
			if (matches.length !== 1) return [];
			const value = Number(matches[0][1].replace(/[ ,]/g, ""));
			return Number.isSafeInteger(value) ? [{name, signal, value}] : [];
		})
		.sort((a, b) => b.value - a.value);
}

/** What a competitor is compared by, in the words of the product type. */
export function matchAxes({audience, need, offer, price}: Match, type: AnalysisBrief["type"]) {
	const game = type === "game";
	return [
		{label: "Audience", level: audience},
		{label: game ? "Genre" : "Need", level: need},
		{label: game ? "Mechanics" : "Solution", level: offer},
		{label: "Price", level: price},
	].map(({label, level}) => ({
		label,
		level,
		text: level === null ? "Unknown" : ["Different", "Partial", "Same"][level],
	}));
}

/** From 0 to 1 over the known axes; `null` — too little is known to judge. */
export function closeness(match?: Match) {
	if (!match) return null;
	const known = [match.audience, match.need, match.offer, match.price].filter(v => v !== null);
	return known.length < 2 ? null : known.reduce<number>((sum, v) => sum + v, 0) / (known.length * 2);
}

export function closenessName(value: number | null) {
	if (value === null) return null;
	return value >= 0.7 ? "Close competitor" : value >= 0.4 ? "Partly similar" : "Distant alternative";
}

/** The closest to the idea come first; those without a rating keep their order at the end. */
export function rankCompetitors<T extends {match?: Match}>(competitors: T[]) {
	return competitors
		.map(item => ({item, close: closeness(item.match)}))
		.sort((a, b) => (b.close ?? -1) - (a.close ?? -1));
}

const inputNames = {
	price: "the price",
	unitCost: "the cost per unit",
	fixedCosts: "the fixed costs",
	sales: "the sales volume",
};

export function assumedNote({assumed}: SalesModel) {
	if (!assumed?.length) return null;
	const names = new Intl.ListFormat("en").format(assumed.map(key => inputNames[key]));
	return `This is a rough estimate. No exact data was found, so the agent assumed ${names}.`;
}

export type Chart = {
	title: string;
	note: string;
	rows: {name: string; value: number; signal: string}[];
	percent?: boolean;
};

export function activityChart({competitors}: MarketReport["landscape"]) {
	const groups = new Map<string, Chart>();
	for (const {name, activity, signal} of competitors) {
		if (!activity) continue;
		const {metric, period, value} = activity;
		// Steam records a separate UTC timestamp for each title in the same scan.
		const live =
			(metric === "Players online" || metric === "Игроков онлайн") &&
			/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(period) &&
			Number.isFinite(Date.parse(period));
		const key = JSON.stringify([metric, live ? period.slice(0, 13) : period]);
		const group = groups.get(key) ?? {
			title: metric,
			note: live ? formatDateTime(period) : period,
			rows: [],
		};
		group.rows.push({name, value, signal: excerpt(signal)});
		groups.set(key, group);
	}
	const group = [...groups.values()].sort((a, b) => b.rows.length - a.rows.length)[0];
	if (!group || group.rows.length < 2) return null;
	return {
		title: group.title,
		note: `${group.note} · ${group.rows.length > 5 ? "Top 5 of " + group.rows.length : group.rows.length + " of " + competitors.length}`,
		rows: group.rows.sort((a, b) => b.value - a.value).slice(0, 5),
	};
}

export type ResultData = {
	brief: AnalysisBrief;
	report: NonNullable<Analysis["sections"]>;
	date: string;
	attachments?: Attachment[];
};

function link(title: string, url: string) {
	return `[${title.replace(/([\\[\]])/g, "\\$1")}](<${url}>)`;
}

function findings(items: Evidence[]) {
	return items.map(({title, url, detail}) => `### ${link(title, url)}\n\n${detail}`);
}

export function estimate({price, unitCost, fixedCosts, sales}: SalesModel) {
	// Use integer hundredths so a sale at the break-even point nets exactly zero.
	const unit = Math.round(price * 100);
	const cost = Math.round(unitCost * 100);
	const fixed = Math.round(fixedCosts * 100);
	const scenarios = sales.map((volume, i) => {
		const revenue = volume * unit;
		const expenses = fixed + volume * cost;
		return {
			label: ["Cautious", "Base", "High"][i],
			volume,
			revenue: revenue / 100,
			expenses: expenses / 100,
			profit: (revenue - expenses) / 100,
		};
	});
	const breakEven = unit > cost ? Math.ceil(fixed / (unit - cost)) : null;
	return {scenarios, breakEven};
}

export function threshold(breakEven: number | null) {
	if (breakEven === null) return "At this price sales will not make a profit.";
	if (breakEven === 0) return "Profitable from the first sale.";
	return `Sales to break even: ${breakEven.toLocaleString("en-US")}.`;
}

function financialSections(model?: Economics) {
	if (!model) return [];
	const title = "## Revenue and profit in the first 12 months";
	if ("missing" in model) return [title, model.missing];
	const {scenarios, breakEven} = estimate(model);
	return [
		title,
		`**${model.offer}** · ${model.currency} · Unit of sale: ${model.unit}`,
		`Price: ${model.price}. Cost per unit: ${model.unitCost}. Fixed costs including launch: ${model.fixedCosts}.`,
		[
			"| Scenario | Sales | Revenue | Costs | Profit before tax |",
			"| --- | ---: | ---: | ---: | ---: |",
			...scenarios.map(
				s => `| ${s.label} | ${s.volume} | ${s.revenue} | ${s.expenses} | ${s.profit} |`
			),
		].join("\n"),
		threshold(breakEven),
		assumedNote(model),
		"### Assumptions and sources of the estimate",
		model.assumptions,
		...findings(model.sources),
	];
}

function decisionSections({context, comparison, conclusion}: DecisionReport) {
	return [
		"## Recommendation",
		`**${decisions[conclusion.verdict]}**`,
		conclusion.recommendation,
		"### What speaks against it",
		conclusion.counterargument,
		"### Confidence in the conclusion",
		conclusion.confidence,
		`## ${decisionSteps.comparison}`,
		"### How it is now",
		context.baseline,
		"### What matters",
		context.goal,
		...[comparison.current, comparison.proposed].flatMap((option, i) => [
			`### ${i === 0 ? decisions.keep : decisions.change}`,
			`**Pros** — ${option.benefit}`,
			`**Cons** — ${option.drawback}`,
			`**Costs and risks** — ${option.cost}`,
		]),
		...comparison.impact.flatMap(row => [
			`### ${row.audience}`,
			`**Now** — ${row.current}`,
			`**After the change** — ${row.proposed}`,
		]),
		"## How to test the decision",
		conclusion.experiment,
		"### When to change",
		conclusion.adoptIf,
		"### When to stop",
		conclusion.stopIf,
		"## What the conclusion is based on",
		...findings(context.evidence),
		!context.evidence.length && "No confirmed examples from public sources.",
		"### Assumptions and limits",
		context.assumptions,
	];
}

function preferenceSections(data: MarketReport["preferences"], type: AnalysisBrief["type"]) {
	const {axes, reviews, method, pains} = data;
	return [
		`## ${marketSteps.preferences}`,
		method,
		`### What ${markets[type].audience} value`,
		`Reviews in the sample: ${reviews.length}. One review can praise several qualities.`,
		...preferencesByPopularity(data).map(
			({label, hits, share}) =>
				`- ${label} — ${hits.length} of ${reviews.length} (${Math.round(share * 100)}%)`
		),
		...reviews.flatMap(({product, url, detail, likes}) => [
			`#### ${link(product, url)}`,
			detail,
			likes.length
				? `**What they praise** — ${likes.map(index => axes[index - 1]).join(", ")}`
				: "No praise for these qualities.",
		]),
		"### What problems remain",
		...findings(pains),
		!pains.length && "No recurring problems were confirmed in this sample.",
	];
}

function researchSections(report: AnalysisReport | MarketReport, type: AnalysisBrief["type"]) {
	const study = "landscape" in report;
	const naming = study ? null : report.naming;
	const market = study ? report.landscape : report.market;
	const coverage = study ? report.landscape.coverage : null;
	const strategy = study ? report.opportunities : report.strategy;
	const profile = profiles[type];
	return [
		"## Recommendation",
		strategy.recommendation,
		"### Confidence in the conclusions",
		strategy.confidence,
		"### First step",
		strategy.firstStep,
		...financialSections(strategy.economics),
		...(naming
			? [
					`## ${steps.naming}`,
					`**${verdicts[naming.verdict]}**`,
					naming.summary,
					naming.scope,
					...naming.domains.map(
						({domain, status, checkedAt, url}) =>
							`- ${link(domain, url)} — ${registration[status]} (${checkedAt})`
					),
					naming.domains.length &&
						"No record in the registry does not guarantee that the domain can be bought. Check it with a registrar first.",
					...findings(naming.checks),
					"### What to do about the name",
					naming.alternatives,
				]
			: []),
		`## ${study ? marketSteps.landscape : steps.market}`,
		`**${verdicts[market.verdict]}**`,
		market.summary,
		...(coverage
			? [
					"### Research coverage",
					`Examined ${coverage.examined}` +
						(coverage.total === null
							? ". The full size of the market is unknown."
							: ` of ${coverage.total}`),
					coverage.scope,
					coverage.url && link("Source of the sample", coverage.url),
				]
			: []),
		"### Who it is for",
		market.audience,
		"### What is known about demand",
		market.demand,
		...findings(market.signals),
		`### ${study ? "Comparing the offers" : profile.comparison}`,
		!market.competitors.length && "No confirmed alternatives to compare.",
		...market.competitors.flatMap((item, i) => {
			const activity = study ? report.landscape.competitors[i].activity : null;
			return [
				`#### ${link(item.name, item.url)}`,
				item.price,
				`**${study ? "Segment and offer" : "In common"}** — ${item.overlap}`,
				study &&
					(activity
						? `**${activity.metric}** — ${activity.value} · ${link(activity.period, activity.url)}`
						: "Activity data is not available."),
				`**${study ? "Observation" : profile.signal}** — ${item.signal}`,
				`**Limitations** — ${item.weakness}`,
				...(item.match
					? [
							`**Closeness to the idea** — ${matchAxes(item.match, type)
								.map(axis => `${axis.label}: ${axis.text.toLowerCase()}`)
								.join(", ")}`,
							`**In common with the idea** — ${item.match.same}`,
							`**How the idea differs** — ${item.match.difference}`,
						]
					: []),
			];
		}),
		"### Limitations of the research",
		market.limits,
		"### What the audience is missing",
		market.gap,
		...(study ? preferenceSections(report.preferences, type) : []),
		`## ${study ? marketSteps.opportunities : steps.strategy}`,
		...strategy.directions.flatMap(item => [
			`### ${item.title}`,
			item.change,
			`**${study ? "Why it is easier to start here" : "How to stand out"}** — ${item.reason}`,
			`**Costs and risks** — ${item.risk}`,
			`**How to test** — ${item.test}`,
		]),
	];
}

export function reportTitle(brief: AnalysisBrief) {
	return brief.mode === "market"
		? brief.topic
		: brief.mode === "decision"
			? brief.project.name
			: brief.name;
}

function inputs(brief: AnalysisBrief) {
	if (brief.mode === "market")
		return ["## Research parameters", brief.topic, brief.platform || "Various platforms"];
	if (brief.mode === "decision") {
		const {project} = brief;
		return [
			"## Initial data",
			"### Proposal",
			brief.change,
			`**Project** — ${project.name}`,
			project.description,
			[
				projectStateNames[project.state],
				...(project.platforms ?? []).map(p => gamePlatformNames[p]),
				project.engine && engineNames[project.engine],
				project.framework && frameworkNames[project.framework],
				...(project.languages ?? []).map(l => languageNames[l]),
			]
				.filter(Boolean)
				.join(" · "),
			brief.current && `**How it is now** — ${brief.current}`,
		];
	}
	return [
		"## Original idea",
		brief.idea,
		brief.domain && `**Domain base** — ${brief.domain}`,
		brief.source?.context && `**Niche from the market analysis** — ${brief.source.context.direction.title}`,
	];
}

export function reportMarkdown({brief, report, date, attachments}: ResultData) {
	const {highlights} =
		"conclusion" in report
			? report.conclusion
			: "landscape" in report
				? report.opportunities
				: report.strategy;
	const sections =
		"conclusion" in report ? decisionSections(report) : researchSections(report, brief.type);
	return (
		[
			`# ${reportTitle(brief)}`,
			`${brief.mode ? modes[brief.mode] : "Idea analysis"} · ${projectTypeNames[brief.type]} · ${date}`,
			...(highlights
				? ["## In short", highlights.takeaway, highlights.nextStep, highlights.confidence]
				: []),
			...sections,
			...inputs(brief),
			brief.focus && `**What to consider** — ${brief.focus}`,
			attachments?.length && "### Attachments",
			...(attachments ?? []).map(file => `- ${file.fileName}`),
		]
			.filter(Boolean)
			.join("\n\n") + "\n"
	);
}
