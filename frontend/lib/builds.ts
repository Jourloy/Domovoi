import type {Build, BuildAgents, BuildSetup, BuildStage, Project, ProjectType} from "./api";

export type BuildSize = "small" | "medium" | "large" | "custom";
type ScopeOption = {value: BuildSize; label: string; detail: string};

export const buildScopes: Record<ProjectType, ScopeOption[]> = {
	game: [
		{
			value: "small",
			label: "Demo",
			detail: "The core game loop with a goal and an outcome: a level, a match or a session of 10–15 minutes.",
		},
		{
			value: "medium",
			label: "Small game",
			detail: "Several levels, maps or modes, a menu and a clear ending.",
		},
		{
			value: "large",
			label: "Full game",
			detail: "Everything the description promises. For example, a campaign of 3–5 hours or online matches with matchmaking and ratings.",
		},
		{
			value: "custom",
			label: "Custom scope",
			detail: "Name the modes, the number of levels or maps and the length.",
		},
	],
	site: [
		{value: "small", label: "One page", detail: "For example, a landing page for a service with a request form."},
		{
			value: "medium",
			label: "3–5 pages",
			detail: "For example, home, services, portfolio and contacts.",
		},
		{
			value: "large",
			label: "Large site",
			detail: "Several sections and user flows. For example, a catalog with search, filters and ordering.",
		},
		{
			value: "custom",
			label: "Custom scope",
			detail: "List the pages you need and what a visitor can do.",
		},
	],
	app: [
		{
			value: "small",
			label: "One user flow",
			detail: "For example, add an expense and see the total for the day.",
		},
		{
			value: "medium",
			label: "2–3 user flows",
			detail: "For example, expense tracking, history and a monthly report.",
		},
		{
			value: "large",
			label: "Full version",
			detail: "Several connected sections. For example, shared budgets, roles, reports and export.",
		},
		{
			value: "custom",
			label: "Custom scope",
			detail: "Describe the main screens and features of the app.",
		},
	],
	other: [
		{value: "small", label: "One task", detail: "For example, convert a single file."},
		{
			value: "medium",
			label: "Working version",
			detail: "Several connected actions. For example, processing a folder and an error report.",
		},
		{
			value: "large",
			label: "Extended version",
			detail: "Several use cases. For example, batch processing, a schedule and a run log.",
		},
		{
			value: "custom",
			label: "Custom scope",
			detail: "Say what has to be ready and how to check it.",
		},
	],
};

export function scopeText(type: ProjectType | null, size: BuildSize | null, custom: string) {
	if (!type || !size) return null;
	if (size === "custom") return custom.trim() || null;
	const choice = buildScopes[type].find(option => option.value === size)!;
	return `${choice.label}. ${choice.detail}`;
}

/** The builder can do the tasks of a larger project alone in separate sessions. */
export function buildDefaults(size: BuildSize | null, builderId: string | null) {
	const plan = size !== null && size !== "small";
	return {
		workers: plan && builderId ? [builderId] : [],
		maxWorkers: size === "small" ? 2 : size === "medium" ? 3 : 6,
		review: plan,
	};
}

export const buildStageNames: Record<BuildStage, string> = {
	analysis: "Market analysis",
	analysis_review: "Choose a direction",
	references: "References",
	references_review: "Review the references",
	planning: "Work plan",
	worker: "Working on tasks",
	building: "Building the project",
	assets: "Making 3D models",
	review: "Build evaluation",
	demo: "Recording the demo",
	done: "Project ready",
};

export type BuildActivity = {
	stage: Exclude<BuildStage, "done"> | "concept";
	agentId: string | null;
	text: string;
};

/** Only the current turn is animated. A question or the final result takes the scene's place. */
export function buildActivity(build: Build): BuildActivity | null {
	const {stage, assignee} = build;
	if (build.questionId || stage === "done") return null;
	if (stage === "analysis_review") return {stage, agentId: null, text: "Which direction to choose?"};
	if (stage === "references_review") return {stage, agentId: null, text: "Do the drawings need changes?"};
	if (!assignee) return null;
	if (stage === "assets") {
		// The project keeps the requester as its assignee while the model tasks run.
		const active = build.models.filter(model => model.stage !== "saved" && !model.questionId);
		if (!active.length) return null;
		if (active.every(model => model.stage === "references"))
			return {stage: "concept", agentId: build.modelArtistId, text: "is sketching the 3D model"};
		return {stage, agentId: build.modelerId ?? assignee.id, text: "is making the 3D model"};
	}
	const actions = {
		analysis: "is researching the market",
		references: "is drawing references",
		planning: "is writing the work plan",
		worker: `is working on task ${build.results.length + 1} of ${build.taskWorkers.length}`,
		building: "is building the project",
		review: "is checking the build",
		demo: "is recording the demo",
	};
	return {stage, agentId: assignee.id, text: actions[stage]};
}

export function buildSteps({stage, analystId, artistId, workers, taskWorkers, reviewerId, results}: Build) {
	const stages: BuildStage[] = [];
	if (analystId) stages.push("analysis", "analysis_review");
	if (artistId) stages.push("references", "references_review");
	if (workers.length) stages.push("planning", "worker");
	stages.push("building");
	if (reviewerId) stages.push("review");
	stages.push("demo");
	const active =
		stage === "assets" ? (results.length < taskWorkers.length ? "worker" : "building") : stage;
	return {
		steps: stages.map(item => buildStageNames[item]),
		current: stage === "done" ? stages.length : stages.indexOf(active),
	};
}

/**
 * The stages a new build is set up to go through and who does each: agents by id, nobody for the stages where the person who
 * creates the project decides.
 */
export function plannedStages(setup: BuildSetup): {stage: BuildStage; by: string[]}[] {
	const {analystId, artistId, builderId, workers, reviewerId, allowModels, modelArtistId, modelerId} = setup;
	const stages: {stage: BuildStage; by: (string | null)[]}[] = [];
	if (analystId) stages.push({stage: "analysis", by: [analystId]}, {stage: "analysis_review", by: []});
	if (artistId) stages.push({stage: "references", by: [artistId]}, {stage: "references_review", by: []});
	if (workers.length) stages.push({stage: "planning", by: [builderId]}, {stage: "worker", by: workers});
	stages.push({stage: "building", by: [builderId]});
	if (allowModels) stages.push({stage: "assets", by: [modelArtistId, modelerId ?? builderId]});
	if (reviewerId) stages.push({stage: "review", by: [reviewerId]});
	stages.push({stage: "demo", by: [builderId]});
	return stages.map(({stage, by}) => ({stage, by: [...new Set(by.filter(id => id !== null))]}));
}

export type BuildRole = {
	key: Exclude<keyof BuildAgents, "workers"> | `worker${number}`;
	name: string;
	agentId: string | null;
	/** Only an agent that can draw fits. */
	draws?: boolean;
	/** The agent works now, or has asked something and waits. */
	active: boolean;
};

/** The agents that still have work in the build, in the order of the stages. */
export function buildRoles(build: Build): BuildRole[] {
	const {stage, builderId, workers, taskWorkers, results} = build;
	const solo = workers.length === 1 && workers[0] === builderId;
	const before = (...stages: BuildStage[]) => stages.includes(stage);
	const analysing = before("analysis", "analysis_review");
	const drawing = analysing || before("references", "references_review");
	const tasks = drawing || stage === "planning" || results.length < taskWorkers.length;
	const modeled = (drawn: boolean) =>
		stage === "assets" && build.models.some(model => model.stage !== "saved" && (model.stage === "references") === drawn);
	const roles: (BuildRole | false)[] = [
		analysing && {key: "analystId", name: "Analyst", agentId: build.analystId, active: stage === "analysis"},
		drawing && {key: "artistId", name: "Artist", agentId: build.artistId, draws: true, active: stage === "references"},
		{
			key: "builderId",
			name: workers.length && !solo ? "Orchestrator" : "Builder",
			agentId: builderId,
			active: before("planning", "building", "demo") || (solo && stage === "worker"),
		},
		...(tasks && !solo
			? workers.map((agentId, place): BuildRole => ({
					key: `worker${place}`,
					name: workers.length > 1 ? `Task worker ${place + 1}` : "Task worker",
					agentId,
					active: stage === "worker" && taskWorkers[results.length] === agentId,
				}))
			: []),
		build.allowModels &&
			stage !== "demo" && {
				key: "modelArtistId",
				name: "3D model artist",
				agentId: build.modelArtistId,
				draws: true,
				active: modeled(true),
			},
		build.allowModels &&
			stage !== "demo" && {
				key: "modelerId",
				name: "3D modeler",
				agentId: build.modelerId ?? build.assignee?.id ?? builderId,
				active: modeled(false),
			},
		stage !== "demo" && {key: "reviewerId", name: "Evaluator", agentId: build.reviewerId, active: stage === "review"},
	];
	return stage === "done" ? [] : roles.filter(role => role !== false).filter(role => role.agentId);
}

/** What to send for the agents chosen by role: only what has changed, the workers as a whole team. */
export function buildAgents(build: Build, chosen: Partial<Record<BuildRole["key"], string>>): BuildAgents {
	const agents: BuildAgents = {};
	let workers = build.workers;
	for (const {key, agentId} of buildRoles(build)) {
		const next = chosen[key];
		if (!next || next === agentId) continue;
		if (key.startsWith("worker")) workers = workers.map((id, place) => (key === `worker${place}` ? next : id));
		else agents[key as Exclude<keyof BuildAgents, "workers">] = next;
		// The builder who does the tasks alone is its own worker.
		if (key === "builderId" && workers.length === 1 && workers[0] === agentId) workers = [next];
	}
	return workers === build.workers ? agents : {...agents, workers};
}

/** The agents have finished the person's project, and they have not opened it yet. */
export function isReady(project: Pick<Project, "build">, viewerId: string) {
	return project.build?.awaitedBy === viewerId;
}
