import type {Attachment, Project, ProjectType} from "./api";
import {backText, computerOf, limitOf, type AutomationState} from "./automation";
import type {BuildActivity} from "./builds";
import {gamePlatformNames, gamePlatformOrder} from "./format";
import {t} from "./language";

export const analysisTextLimit = 20_000;
export const analysisFileLimit = 10;

// Count Unicode code points just like the API, including emoji.
export const analysisLength = (text: string) => Array.from(text.trim()).length;

export const modes = {get market() { return t("Market analysis"); }, get idea() { return t("Idea analysis"); }, get decision() { return t("Decision analysis"); }};
export type AnalysisMode = keyof typeof modes;
type DecisionRequest = {
	mode: "decision";
	projectId: string;
	change: string;
	current: string;
	focus: string;
};
export type AnalysisRequest =
	| DecisionRequest
	| {
			mode: "market";
			type: ProjectType;
			topic: string;
			platform: string;
			focus: string;
	  }
	| {
			mode?: never;
			type: ProjectType;
			name: string;
			domain?: string;
			idea: string;
			focus: string;
			source?: {
				marketId: string;
				niche: number;
				context?: {
					topic: string;
					platform: string;
					audience: string;
					gap: string;
					direction: MarketReport["opportunities"]["directions"][number];
				};
			};
	  };
export type AnalysisBrief =
	| Exclude<AnalysisRequest, DecisionRequest>
	| (DecisionRequest & {
			type: ProjectType;
			project: Pick<
				Project,
				"name" | "description" | "state" | "platforms" | "engine" | "framework" | "languages"
			>;
	  });
export const steps = {
	get naming() { return t("Name check"); },
	get market() { return t("Demand and competitors"); },
	get strategy() { return t("Ways to develop it"); },
};
export const marketSteps = {
	get landscape() { return t("Supply and demand"); },
	get preferences() { return t("Reviews and preferences"); },
	get opportunities() { return t("Niches to start in"); },
};
export const decisionSteps = {
	get context() { return t("Problem and facts"); },
	get comparison() { return t("Comparing the options"); },
	get conclusion() { return t("Recommendation and test"); },
};
export const analysisSteps = {idea: steps, market: marketSteps, decision: decisionSteps};
export type AnalysisSummary = {
	mode: AnalysisMode;
	focus: string | null;
	type: ProjectType;
	name: string;
	id: string;
	stage:
		| keyof typeof steps
		| keyof typeof marketSteps
		| keyof typeof decisionSteps
		| "done"
		| "failed";
	/** The agent of the current stage. */
	agentId: string | null;
	/** The agent chosen for every stage; `null` — any enabled agent. */
	assigneeId: string | null;
	createdAt: string;
	finishedAt: string | null;
	/** Only for an archived report: when it is deleted. */
	deletesAt?: string | null;
};

/** The sections of the list that have reports, in the order they are shown. */
export function analysisGroups<T extends Pick<AnalysisSummary, "stage">>(items: T[]) {
	const of = (item: T) => (item.stage === "done" || item.stage === "failed" ? item.stage : "running");
	return (
		[
			["running", t("In progress")],
			["failed", t("Not finished")],
			["done", t("Done")],
		] as const
	)
		.map(([key, title]) => ({key, title, items: items.filter(item => of(item) === key)}))
		.filter(group => group.items.length);
}

/** The project scene plays only for a stage actually claimed by an agent. */
export function analysisActivity(
	{agentId, stage}: AnalysisSummary,
	skipDomains = false
): BuildActivity | null {
	if (!agentId || stage === "done" || stage === "failed") return null;
	const actions = {
		naming: ["analysis", skipDomains ? t("is checking the name") : t("is checking the name and domains")],
		market: ["analysis", t("is comparing competitors and demand")],
		strategy: ["planning", t("is looking for ways to develop it")],
		landscape: ["analysis", t("is studying what the market offers")],
		preferences: ["worker", t("is going through user reviews")],
		opportunities: ["planning", t("is comparing niches to start in")],
		context: ["analysis", t("is studying the problem and similar solutions")],
		comparison: ["worker", t("is comparing the effects on users")],
		conclusion: ["planning", t("is preparing a recommendation and a test plan")],
	} as const;
	const [scene, text] = actions[stage];
	return {agentId, stage: scene, text};
}

export type Evidence = {title: string; detail: string; url: string};
export type Highlights = {takeaway: string; nextStep: string; confidence: string};
export type SalesModel = {
	offer: string;
	unit: string;
	currency: string;
	price: number;
	unitCost: number;
	fixedCosts: number;
	sales: [number, number, number];
	assumptions: string;
	sources: Evidence[];
	/** The inputs the agent had to guess; older reports do not say. */
	assumed?: ("price" | "unitCost" | "fixedCosts" | "sales")[];
};
/** How close a competitor is to the idea: 2 — the same, 1 — partly, 0 — different, `null` — unknown. */
export type Match = Record<"audience" | "need" | "offer" | "price", 0 | 1 | 2 | null> & {
	same: string;
	difference: string;
};
export type Economics = SalesModel | {missing: string};
export type AnalysisReport = {
	naming: {
		verdict: "collision" | "similar" | "clear" | "unknown";
		summary: string;
		scope: string;
		checks: Evidence[];
		domains: {
			domain: string;
			status: "registered" | "missing" | "unknown";
			checkedAt: string;
			url: string;
		}[];
		alternatives: string;
	};
	market: {
		verdict: "crowded" | "moderate" | "sparse" | "unknown";
		summary: string;
		audience: string;
		demand: string;
		gap: string;
		limits: string;
		signals: Evidence[];
		competitors: {
			name: string;
			overlap: string;
			price: string;
			signal: string;
			weakness: string;
			url: string;
			match?: Match;
		}[];
	};
	strategy: {
		highlights?: Highlights;
		economics?: Economics;
		recommendation: string;
		confidence: string;
		firstStep: string;
		directions: {title: string; change: string; reason: string; risk: string; test: string}[];
	};
};
export type MarketReport = {
	landscape: Omit<AnalysisReport["market"], "competitors"> & {
		coverage: {scope: string; total: number | null; examined: number; url: string | null};
		competitors: (AnalysisReport["market"]["competitors"][number] & {
			activity: {metric: string; value: number; period: string; url: string} | null;
		})[];
	};
	preferences: {
		method: string;
		axes: string[];
		reviews: {product: string; detail: string; url: string; likes: number[]}[];
		pains: Evidence[];
	};
	opportunities: AnalysisReport["strategy"];
};
type DecisionOption = {benefit: string; drawback: string; cost: string};
export type DecisionReport = {
	context: {baseline: string; goal: string; assumptions: string; evidence: Evidence[]};
	comparison: {
		current: DecisionOption;
		proposed: DecisionOption;
		impact: {audience: string; current: string; proposed: string}[];
	};
	conclusion: {
		highlights?: Highlights;
		verdict: "keep" | "change" | "test";
		recommendation: string;
		confidence: string;
		counterargument: string;
		experiment: string;
		adoptIf: string;
		stopIf: string;
	};
};
export type Analysis = AnalysisSummary & {
	brief: AnalysisBrief;
	attachments?: Attachment[];
	sections: AnalysisReport | MarketReport | DecisionReport | null;
};

export function preferencesByPopularity({axes, reviews}: MarketReport["preferences"]) {
	if (!reviews.length) return [];
	return axes
		.map((label, i) => {
			const hits = reviews.filter(review => review.likes.includes(i + 1));
			return {label, hits, share: hits.length / reviews.length};
		})
		.sort((a, b) => b.share - a.share);
}

export const markets = {
	game: {
		get topic() { return t("Indie games"); },
		get platforms() { return ["Steam", "itch.io", "Roblox", "Google Play", "App Store"]; },
		get focus() { return t("For example, sandbox games with two-player co-op, up to $15"); },
		get metrics() { return t("Games in the catalog, prices, concurrent players and activity peaks if the platform publishes them."); },
		get audience() { return t("players"); },
	},
	site: {
		get topic() { return t("Finding a tutor"); },
		get platforms() { return [t("Yandex"), t("Google")]; },
		get focus() { return t("For example, parents of schoolchildren in London looking for a math tutor"); },
		get metrics() { return t("Sites in search results for the target queries, traffic from public data and the path to a request."); },
		get audience() { return t("visitors"); },
	},
	app: {
		get topic() { return t("Task planners"); },
		get platforms() { return ["App Store", "Google Play", t("RuStore"), t("Microsoft Store")]; },
		get focus() { return t("For example, shift planning for small teams, up to $5 a month"); },
		get metrics() { return t("Apps in the category, plans, installs and rating trends from public data."); },
		get audience() { return t("users"); },
	},
	other: {
		get topic() { return t("Online drawing courses"); },
		get platforms() { return [t("Marketplaces"), t("Social networks"), t("Search engines")]; },
		get focus() { return t("For example, classes for adult beginners, English-speaking audience"); },
		get metrics() { return t("Offers on the market, prices, sales channels and available signs of demand."); },
		get audience() { return t("customers"); },
	},
};

export const profiles: Record<
	ProjectType,
	{idea: string; focus: string; market: string; signal: string; comparison: string}
> = {
	game: {
		get signal() { return t("Activity and reviews"); },
		get comparison() { return t("Similar games"); },
		get idea() { return t("What does the player do, alone or with friends? How does one session differ from another?"); },
		get focus() { return t("For example, two-player co-op on Steam, up to $15"); },
		get market() { return t("Games with similar mechanics, prices, player activity and common complaints in reviews."); },
	},
	site: {
		get signal() { return t("Search and the path to a request"); },
		get comparison() { return t("Sites and alternatives"); },
		get idea() { return t("What is the visitor looking for? What should they do on the site?"); },
		get focus() { return t("For example, parents in London, finding after-school clubs and booking a class"); },
		get market() { return t("Search queries, sites and directories in search results, offers and the path to a request."); },
	},
	app: {
		get signal() { return t("Ratings and user experience"); },
		get comparison() { return t("Apps and alternatives"); },
		get idea() { return t("What problem does the app solve? Why would people come back to it?"); },
		get focus() { return t("For example, freelancers on iOS and Android, a subscription up to $5 a month"); },
		get market() { return t("Apps and built-in device features, plans, reviews and reasons to switch."); },
	},
	other: {
		get signal() { return t("Signs of demand"); },
		get comparison() { return t("Compared with"); },
		get idea() { return t("What do you want to offer, to whom, and how do these people solve the problem now?"); },
		get focus() { return t("For example, independent workshops in the UK, sales through partners"); },
		get market() { return t("Direct competitors, the usual ways to solve the problem, costs and reasons to choose."); },
	},
};

const latin = "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch y e yu ya".split(" ");
const letters = Object.fromEntries(
	Array.from("абвгдеёжзийклмнопрстуфхцчшщыэюя", (letter, i) => [letter, latin[i]])
);

export function domainLabel(name: string) {
	return name
		.toLowerCase()
		.replace(/[а-яё]/g, letter => letters[letter] ?? "")
		.normalize("NFD")
		.replace(/[^a-z0-9-]/g, "")
		.replace(/-+/g, "-")
		.slice(0, 63)
		.replace(/^-|-$/g, "");
}

export function validDomainLabel(label: string) {
	return label === "" || /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
}

// Match the forms' maxlength even for text containing emoji.
function shorten(text: string, limit: number) {
	if (text.length <= limit) return text;
	return (
		text
			.slice(0, limit - 1)
			.replace(/[\ud800-\udbff]$/, "")
			.trimEnd() + "…"
	);
}

// Preserve the user's text and make room for each finding if the report exceeds the form limit.
function fitBrief(main: string, findings: string[], limit: number) {
	const full = [main, ...findings].join("\n\n");
	if (full.length <= limit) return full;
	const intro = shorten(main, Math.floor(limit / 2));
	const available = Math.floor((limit - intro.length) / findings.length) - 2;
	return [intro, ...findings.map(text => shorten(text, available))].join("\n\n");
}

export function ideaFromNiche(
	{id, stage, brief, sections}: Analysis,
	index: string
): AnalysisBrief | null {
	if (stage !== "done" || brief.mode !== "market" || !sections || !("opportunities" in sections))
		return null;
	if (!/^(0|[1-9]\d*)$/.test(index)) return null;
	const niche = Number(index);
	const chosen = sections.opportunities.directions[niche];
	if (!chosen) return null;
	const name = shorten(chosen.title.trim().replace(/\s+/g, " "), 120);
	const market = [brief.topic, brief.platform].filter(Boolean).join(" · ");
	const focus = [market, brief.focus].filter(Boolean).join("\n");
	const moveMarket = analysisLength(focus) > analysisTextLimit;
	const idea = [
		...(moveMarket ? [market] : []),
		chosen.change,
		t("Why: {reason}", {reason: chosen.reason}),
		t("Risks: {risk}", {risk: chosen.risk}),
		t("Demand test: {test}", {test: chosen.test}),
	].join("\n\n");
	return {
		type: brief.type,
		name,
		domain: domainLabel(name),
		idea,
		focus: moveMarket ? brief.focus : focus,
		source: {marketId: id, niche},
	};
}

export type ProjectDraft = Pick<Project, "name" | "description" | "type" | "platforms"> & {
	analysisId: string;
	marketId?: string;
};

export function projectFromIdea(
	{id, stage, brief, sections}: Analysis,
	slug: string
): ProjectDraft | null {
	if (stage !== "done" || brief.mode || !sections || !("naming" in sections)) return null;
	const {naming, market, strategy} = sections;
	const {name, type, source, domain} = brief;
	const stores = (source?.context?.platform || brief.focus)
		.trim()
		.toLowerCase()
		.split(/\s*(?:[,;/+]|\s(?:and|и)\s)\s*/);
	const platforms =
		type === "game"
			? gamePlatformOrder.filter(key => stores.includes(gamePlatformNames[key].toLowerCase()) || (key === "browser" && stores.includes(key)))
			: [];
	const reports = [
		t("[Idea analysis](/w/{slug}/analysis/{id})", {slug, id}),
		source && t("[Market analysis](/w/{slug}/analysis/{marketId}#niche-{niche})", {slug, marketId: source.marketId, niche: source.niche}),
	]
		.filter(Boolean)
		.join(" · ");
	// Project descriptions support Markdown. Quoted research must not embed images or attachments.
	const plain = (text: string) =>
		text.replace(/([\\[])/g, "\\$1").replaceAll("attachment:", "attachment&#58;");
	const description = fitBrief(
		plain([brief.idea, brief.focus].filter(Boolean).join("\n\n")),
		[
			domain ? t("**Name “{name}”, domain base {domain}** — {summary}", {name, domain, summary: naming.summary}) : t("**Name “{name}”** — {summary}", {name, summary: naming.summary}),
			t("**Audience** — {audience}", {audience: market.audience}),
			t("**What the audience is missing** — {gap}", {gap: market.gap}),
			t("**Recommendation** — {recommendation}", {recommendation: strategy.recommendation}),
			t("**First step** — {firstStep}", {firstStep: strategy.firstStep}),
		].map(plain),
		10000 - reports.length - 2
	);
	return {
		analysisId: id,
		marketId: source?.marketId,
		name: shorten(name, 80),
		description: `${description}\n\n${reports}`,
		type,
		platforms,
	};
}

/** Enabled agents whose program is on the computer: the project's one, or the main one for an analysis without a project. */
export function readyAgents(state: AutomationState, projectId?: string | null) {
	const computer = computerOf(state, projectId);
	return (state.automation?.agents ?? []).filter(
		a => a.enabled && computer?.agents.some(c => c.id === a.id && c.installed)
	);
}

export function analysisWait(
	state: AutomationState,
	mode: AnalysisMode = "idea",
	skipDomains = false,
	hasFiles = false,
	agentId: string | null = null,
	projectId: string | null = null
) {
	const {automation} = state;
	const computer = computerOf(state, projectId);
	if (!computer)
		return t("Connect the Domovoi app on a computer and turn on at least one agent.");
	if (!computer.online) return t("The computer is offline. Open the Domovoi app there.");
	const supported = {
		idea: computer.analyses && (!skipDomains || computer.optionalDomain),
		market: computer.marketAnalysis,
		decision: computer.decisionAnalysis,
	};
	if (
		!supported[mode] ||
		(hasFiles && !computer.analysisAttachments) ||
		(agentId && !computer.analysisAgent)
	)
		return t("Update the Domovoi app on the computer to run this analysis.");
	if (automation?.paused) return t("Agents are paused.");
	if (computer.pausedAt) return t("The computer is paused.");
	const ready = readyAgents(state, projectId);
	if (!ready.length)
		return t("An analysis needs at least one agent that is turned on and has its program installed.");
	if (agentId && !ready.some(a => a.id === agentId))
		return t("The chosen agent is turned off or its program is not installed on the computer.");
	// Any agent with limit left takes a report nobody is chosen for, so the first one back matters.
	const limits = ready
		.filter(a => !agentId || a.id === agentId)
		.map(a => limitOf(computer, a.id))
		.sort((a, b) => (a && b ? Date.parse(a.until) - Date.parse(b.until) : 0));
	const [first] = limits;
	if (first && limits.every(Boolean))
		return agentId ? t("The subscription limit is used up. The analysis is waiting: the agent {backText}.", {backText: backText(first)}) : t("The subscription limit is used up for all agents. The analysis is waiting: the agent {backText}.", {backText: backText(first)});
	return null;
}
