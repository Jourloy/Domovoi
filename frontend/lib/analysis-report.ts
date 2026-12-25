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
import {inside, locale, t} from "./language";
import {engineNames, frameworkNames, languageNames} from "./stack";

export const decisions = {
	get keep() { return t("Keep it as it is"); },
	get change() { return t("Make the change"); },
	get test() { return t("Test first"); },
};
export const verdicts = {
	get collision() { return t("Name already in use"); },
	get similar() { return t("Similar names exist"); },
	get clear() { return t("No matches found"); },
	get unknown() { return t("Not enough data"); },
	get sparse() { return t("Few direct competitors"); },
	get moderate() { return t("Moderate competition"); },
	get crowded() { return t("High competition"); },
};
export const registration = {
	get registered() { return t("Taken"); },
	get missing() { return t("No record"); },
	get unknown() { return t("Could not check"); },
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
		{label: t("Audience"), level: audience},
		{label: game ? t("Genre") : t("Need"), level: need},
		{label: game ? t("Mechanics") : t("Solution"), level: offer},
		{label: t("Price"), level: price},
	].map(({label, level}) => ({
		label,
		level,
		text: level === null ? t("Unknown") : [t("Different"), t("Partial"), t("Same")][level],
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
	return value >= 0.7 ? t("Close competitor") : value >= 0.4 ? t("Partly similar") : t("Distant alternative");
}

/** The closest to the idea come first; those without a rating keep their order at the end. */
export function rankCompetitors<T extends {match?: Match}>(competitors: T[]) {
	return competitors
		.map(item => ({item, close: closeness(item.match)}))
		.sort((a, b) => (b.close ?? -1) - (a.close ?? -1));
}

const inputNames = {
	get price() { return t("the price"); },
	get unitCost() { return t("the cost per unit"); },
	get fixedCosts() { return t("the fixed costs"); },
	get sales() { return t("the sales volume"); },
};

export function assumedNote({assumed}: SalesModel) {
	if (!assumed?.length) return null;
	const names = new Intl.ListFormat(locale()).format(assumed.map(key => inputNames[key]));
	return t("This is a rough estimate. No exact data was found, so the agent assumed {names}.", {names});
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
		note: `${group.note} · ${group.rows.length > 5 ? t("Top 5 of {length}", {length: group.rows.length}) : t("{length} of {length2}", {length: group.rows.length, length2: competitors.length})}`,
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
			label: [t("Cautious"), t("Base"), t("High")][i],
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
	if (breakEven === null) return t("At this price sales will not make a profit.");
	if (breakEven === 0) return t("Profitable from the first sale.");
	return t("Sales to break even: {breakEven}.", {breakEven: breakEven.toLocaleString(locale())});
}

function financialSections(model?: Economics) {
	if (!model) return [];
	const title = `## ${t("Revenue and profit in the first 12 months")}`;
	if ("missing" in model) return [title, model.missing];
	const {scenarios, breakEven} = estimate(model);
	return [
		title,
		t("**{offer}** · {currency} · Unit of sale: {unit}", {offer: model.offer, currency: model.currency, unit: model.unit}),
		t("Price: {price}. Cost per unit: {unitCost}. Fixed costs including launch: {fixedCosts}.", {price: model.price, unitCost: model.unitCost, fixedCosts: model.fixedCosts}),
		[
			t("| Scenario | Sales | Revenue | Costs | Profit before tax |"),
			"| --- | ---: | ---: | ---: | ---: |",
			...scenarios.map(
				s => `| ${s.label} | ${s.volume} | ${s.revenue} | ${s.expenses} | ${s.profit} |`
			),
		].join("\n"),
		threshold(breakEven),
		assumedNote(model),
		`### ${t("Assumptions and sources of the estimate")}`,
		model.assumptions,
		...findings(model.sources),
	];
}

function decisionSections({context, comparison, conclusion}: DecisionReport) {
	return [
		`## ${t("Recommendation")}`,
		`**${decisions[conclusion.verdict]}**`,
		conclusion.recommendation,
		`### ${t("What speaks against it")}`,
		conclusion.counterargument,
		`### ${t("Confidence in the conclusion")}`,
		conclusion.confidence,
		`## ${decisionSteps.comparison}`,
		`### ${t("How it is now")}`,
		context.baseline,
		`### ${t("What matters")}`,
		context.goal,
		...[comparison.current, comparison.proposed].flatMap((option, i) => [
			`### ${i === 0 ? decisions.keep : decisions.change}`,
			t("**Pros** — {benefit}", {benefit: option.benefit}),
			t("**Cons** — {drawback}", {drawback: option.drawback}),
			t("**Costs and risks** — {cost}", {cost: option.cost}),
		]),
		...comparison.impact.flatMap(row => [
			`### ${row.audience}`,
			t("**Now** — {current}", {current: row.current}),
			t("**After the change** — {proposed}", {proposed: row.proposed}),
		]),
		`## ${t("How to test the decision")}`,
		conclusion.experiment,
		`### ${t("When to change")}`,
		conclusion.adoptIf,
		`### ${t("When to stop")}`,
		conclusion.stopIf,
		`## ${t("What the conclusion is based on")}`,
		...findings(context.evidence),
		!context.evidence.length && t("No confirmed examples from public sources."),
		`### ${t("Assumptions and limits")}`,
		context.assumptions,
	];
}

function preferenceSections(data: MarketReport["preferences"], type: AnalysisBrief["type"]) {
	const {axes, reviews, method, pains} = data;
	return [
		`## ${marketSteps.preferences}`,
		method,
		`### ${t("What {audience} value", {audience: markets[type].audience})}`,
		t("Reviews in the sample: {length}. One review can praise several qualities.", {length: reviews.length}),
		...preferencesByPopularity(data).map(
			({label, hits, share}) =>
				t("- {label} — {length} of {length2} ({share}%)", {label, length: hits.length, length2: reviews.length, share: Math.round(share * 100)})
		),
		...reviews.flatMap(({product, url, detail, likes}) => [
			`#### ${link(product, url)}`,
			detail,
			likes.length
				? t("**What they praise** — {likes}", {likes: likes.map(index => axes[index - 1]).join(", ")})
				: t("No praise for these qualities."),
		]),
		`### ${t("What problems remain")}`,
		...findings(pains),
		!pains.length && t("No recurring problems were confirmed in this sample."),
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
		`## ${t("Recommendation")}`,
		strategy.recommendation,
		`### ${t("Confidence in the conclusions")}`,
		strategy.confidence,
		`### ${t("First step")}`,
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
						t("No record in the registry does not guarantee that the domain can be bought. Check it with a registrar first."),
					...findings(naming.checks),
					`### ${t("What to do about the name")}`,
					naming.alternatives,
				]
			: []),
		`## ${study ? marketSteps.landscape : steps.market}`,
		`**${verdicts[market.verdict]}**`,
		market.summary,
		...(coverage
			? [
					`### ${t("Research coverage")}`,
					coverage.total === null ? t("Examined {examined}. The full size of the market is unknown.", {examined: coverage.examined}) : t("Examined {examined} of {total}", {examined: coverage.examined, total: coverage.total}),
					coverage.scope,
					coverage.url && link(t("Source of the sample"), coverage.url),
				]
			: []),
		`### ${t("Who it is for")}`,
		market.audience,
		`### ${t("What is known about demand")}`,
		market.demand,
		...findings(market.signals),
		`### ${study ? t("Comparing the offers") : profile.comparison}`,
		!market.competitors.length && t("No confirmed alternatives to compare."),
		...market.competitors.flatMap((item, i) => {
			const activity = study ? report.landscape.competitors[i].activity : null;
			return [
				`#### ${link(item.name, item.url)}`,
				item.price,
				`**${study ? t("Segment and offer") : t("In common")}** — ${item.overlap}`,
				study &&
					(activity
						? `**${activity.metric}** — ${activity.value} · ${link(activity.period, activity.url)}`
						: t("Activity data is not available.")),
				`**${study ? t("Observation") : profile.signal}** — ${item.signal}`,
				t("**Limitations** — {weakness}", {weakness: item.weakness}),
				...(item.match
					? [
							t("**Closeness to the idea** — {matchAxes}", {matchAxes: matchAxes(item.match, type)
								.map(axis => `${axis.label}: ${inside(axis.text)}`)
								.join(", ")}),
							t("**In common with the idea** — {same}", {same: item.match.same}),
							t("**How the idea differs** — {difference}", {difference: item.match.difference}),
						]
					: []),
			];
		}),
		`### ${t("Limitations of the research")}`,
		market.limits,
		`### ${t("What the audience is missing")}`,
		market.gap,
		...(study ? preferenceSections(report.preferences, type) : []),
		`## ${study ? marketSteps.opportunities : steps.strategy}`,
		...strategy.directions.flatMap(item => [
			`### ${item.title}`,
			item.change,
			`**${study ? t("Why it is easier to start here") : t("How to stand out")}** — ${item.reason}`,
			t("**Costs and risks** — {risk}", {risk: item.risk}),
			t("**How to test** — {test}", {test: item.test}),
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
		return [`## ${t("Research parameters")}`, brief.topic, brief.platform || t("Various platforms")];
	if (brief.mode === "decision") {
		const {project} = brief;
		return [
			`## ${t("Initial data")}`,
			`### ${t("Proposal")}`,
			brief.change,
			t("**Project** — {name}", {name: project.name}),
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
			brief.current && t("**How it is now** — {current}", {current: brief.current}),
		];
	}
	return [
		`## ${t("Original idea")}`,
		brief.idea,
		brief.domain && t("**Domain base** — {domain}", {domain: brief.domain}),
		brief.source?.context && t("**Niche from the market analysis** — {title}", {title: brief.source.context.direction.title}),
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
			`${brief.mode ? modes[brief.mode] : t("Idea analysis")} · ${projectTypeNames[brief.type]} · ${date}`,
			...(highlights
				? [`## ${t("In short")}`, highlights.takeaway, highlights.nextStep, highlights.confidence]
				: []),
			...sections,
			...inputs(brief),
			brief.focus && t("**What to consider** — {focus}", {focus: brief.focus}),
			attachments?.length && `### ${t("Attachments")}`,
			...(attachments ?? []).map(file => `- ${file.fileName}`),
		]
			.filter(Boolean)
			.join("\n\n") + "\n"
	);
}
