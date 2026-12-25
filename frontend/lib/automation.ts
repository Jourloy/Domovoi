/* How agents work in a workspace: wording and rules shared by the settings and the pages that wait for an agent. */
import type {
	AgentLimit,
	AgentReport,
	Automation,
	AutomationInput,
	Computer,
	ComputerOs,
	ComputerSpecs,
	EvaluationCriteria,
	PathStep,
} from "./api";
import {count} from "./format";
import {perLanguage, t} from "./language";

/** Names of the permission modes the tray app reports; a mode of a newer version is shown as it is called there. */
const modes: Record<string, string> = {
	get auto() { return t("Auto"); },
	get acceptEdits() { return t("File edits only"); },
	get "accept-edits"() { return t("File edits only"); },
	get approve() { return t("Sandbox, leaving it is checked"); },
	get workspace() { return t("Write in the project folder"); },
	get bypassPermissions() { return t("No checks"); },
	get skip() { return t("No checks"); },
	get full() { return t("No sandbox, no checks"); },
};
const efforts: Record<string, string> = {
	get low() { return t("Low"); },
	get medium() { return t("Medium"); },
	get high() { return t("High"); },
	get xhigh() { return t("Very high"); },
	get max() { return t("Maximum"); },
};
export const modeName = (mode: string) => modes[mode] ?? mode;
export const effortName = (effort: string) => efforts[effort] ?? effort;
/** The agent runs any command on the computer, and nobody checks it. */
export const isUnchecked = (mode: string) => ["bypassPermissions", "skip", "full"].includes(mode);

export const osNames: Record<ComputerOs, string> = {macos: "macOS", windows: "Windows", linux: "Linux"};

export type AutomationState = {
	automation: Automation | null;
	/** The main computer, once it has reported. */
	computer: Computer | null;
	/** All of them, the main one first. */
	computers?: Computer[];
	criteria?: EvaluationCriteria;
};

export function computersOf(state: Pick<AutomationState, "computer" | "computers"> | null): Computer[] {
	return state?.computers ?? (state?.computer ? [state.computer] : []);
}

/** The first computer of the project, which may have helpers; without a project, the main one. */
export function computerOf(state: AutomationState, projectId?: string | null): Computer | null {
	const id = projectId ? state.automation?.projectComputers?.[projectId] : undefined;
	return (id && state.computers?.find(computer => computer.id === id)) || state.computer;
}

/** The other computers that work on the project. They wait until their app and that of the first one can share it. */
export function helpersOf(state: AutomationState, projectId: string): Computer[] {
	const ids = state.automation?.projectHelpers?.[projectId] ?? [];
	const helpers = computersOf(state).filter(computer => ids.includes(computer.id) && computer.leases);
	return computerOf(state, projectId)?.leases ? helpers : [];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Whether an issue may require this of the computer: its system or one of its tags. */
const has = (computer: Computer, name: string) =>
	[...(computer.os ? [osNames[computer.os]] : []), ...(computer.tags ?? [])].some(item => same(item, name));

/** All there is to require in the workspace, each with the computers that have it: systems, then tags by name. */
export function requirementsOf(computers: Computer[]): {name: string; computers: Computer[]}[] {
	const names = Object.values(osNames);
	for (const tag of computers.flatMap(computer => computer.tags ?? []).sort((a, b) => a.localeCompare(b)))
		if (!names.some(name => same(name, tag))) names.push(tag);
	return names
		.map(name => ({name, computers: computers.filter(computer => has(computer, name))}))
		.filter(item => item.computers.length);
}

/** The computers of the project that have all an issue requires; without any the issue waits. */
export function ableComputers(state: AutomationState, projectId: string, requires: string[]): Computer[] {
	const first = computerOf(state, projectId);
	return [...(first ? [first] : []), ...helpersOf(state, projectId)].filter(computer =>
		requires.every(name => has(computer, name))
	);
}

/** "Apple M4 Max, 16 cores, 64 GB of memory": what is known of the hardware. */
export function specsText({cpu, cores, memory, gpu}: ComputerSpecs): string {
	return [
		cpu,
		cores && count(cores, ["core", "cores"]),
		memory && t("{memory} GB of memory", {memory: Math.round(memory / 1024 ** 3)}),
		gpu !== cpu && gpu,
	]
		.filter(Boolean)
		.join(", ");
}

export function reportOf(computer: Computer | null, agentId: string): AgentReport | undefined {
	return computer?.agents.find(agent => agent.id === agentId);
}

/** What an agent is and can be set to on all computers together: the same settings go to each of them. */
export function commonReport(computers: Computer[], agentId: string): AgentReport | undefined {
	const reports = computers.flatMap(computer => reportOf(computer, agentId) ?? []);
	if (!reports.length) return undefined;
	const all = (key: "modes" | "efforts" | "models" | "running") => [...new Set(reports.flatMap(report => report[key]))];
	return {
		...reports[0],
		installed: reports.some(report => report.installed),
		modes: all("modes"),
		efforts: all("efforts"),
		models: all("models"),
		running: [...new Set(computers.filter(c => c.online).flatMap(c => reportOf(c, agentId)?.running ?? []))],
	};
}

/** What on the computer keeps the agent from working. */
export function computerTrouble(computer: Computer | null, agentId: string): string | null {
	if (!computer) return t("The Domovoi app is not connected yet.");
	if (!computer.online) return t("The computer with the Domovoi app is offline.");
	const report = reportOf(computer, agentId);
	if (!report) return t("The agent is not connected to the app. Sign in there again to add the agent.");
	if (!report.installed)
		return t("The agent's program was not found on the computer. Install it or set its path in the app.");
	return null;
}

const time = perLanguage(locale => new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hourCycle: "h23"}));
const dayAndTime = perLanguage(locale => new Intl.DateTimeFormat(locale, {
	day: "numeric",
	month: "long",
	hour: "2-digit",
	minute: "2-digit", hourCycle: "h23",
}));

/** The limit of the agent's subscription that keeps it from working now. */
export function limitOf(computer: Computer | null, agentId: string): AgentLimit | null {
	const limit = computer?.online ? reportOf(computer, agentId)?.limit : null;
	return limit && Date.parse(limit.until) > Date.now() ? limit : null;
}

/** When the agent is back, to follow its name: "will be back at 18:40". */
export function backText({until, known}: AgentLimit): string {
	const at = new Date(until);
	const today = at.toDateString() === new Date().toDateString();
	const when = today ? t("at {time}", {time: time().format(at)}) : t("on {dayAndTime}", {dayAndTime: dayAndTime().format(at)});
	return known ? t("will be back {when}", {when}) : t("will try again {when}", {when});
}

/** Why the agent would not take work of the project now, or null when it would. */
export function agentTrouble(
	state: AutomationState,
	agentId: string,
	projectId: string,
	/** Agents create the project: unlike other work, this does not start in the home folder. */
	creating = false
): string | null {
	const first = troubleOn(computerOf(state, projectId), state, agentId, projectId, creating);
	if (!first || creating) return first;
	// Any of the computers that share the project is enough.
	const helps = helpersOf(state, projectId).some(
		computer =>
			computer.projects.includes(projectId) && !troubleOn(computer, state, agentId, projectId, creating)
	);
	return helps ? null : first;
}

function troubleOn(
	computer: Computer | null,
	state: AutomationState,
	agentId: string,
	projectId: string,
	creating: boolean
): string | null {
	const {automation} = state;
	// With several computers the reason is no use without the name of the one it is about.
	const where = computer && computersOf(state).length > 1 ? t("The project is on “{name}”. ", {name: computer.name}) : "";
	const trouble = computerTrouble(computer, agentId);
	if (trouble) return where + trouble;
	if (!automation?.agents.some(agent => agent.id === agentId && agent.enabled))
		return t("The agent is turned off in the settings.");
	if (!automation.projects.includes(projectId)) return t("The project is not open to agents in the settings.");
	if (creating && !computer?.projects.includes(projectId))
		return t("{where}Choose the project folder in the Domovoi app: agents will create the project there.", {where});
	if (automation.paused) return t("Agents are paused.");
	if (computer?.pausedAt) return t("{where}The computer is paused.", {where});
	if (automation.pauses?.some(pause => pause.projectId === projectId)) return t("The project is paused.");
	const limit = limitOf(computer, agentId);
	if (limit) return t("The subscription limit is used up, the agent {backText}.", {backText: backText(limit)});
	return null;
}

/** The path the project follows: its own one, or the common one of the workspace. */
export function pathOf(
	automation: Pick<Automation, "path" | "projectPaths">,
	projectId: string | null
): PathStep[] {
	return (projectId && automation.projectPaths?.[projectId]) || automation.path || [];
}

/** Where the agent takes its work from in the project's path, the first such status when there are more: its own step, or the one of whoever an issue is for. */
export function workStatusOf(
	automation: Pick<Automation, "path" | "projectPaths">,
	projectId: string | null,
	agentId: string
): string | null {
	const work = pathOf(automation, projectId).filter(step => step.kind === "work");
	const step = work.find(item => !item.who && item.agentId === agentId) ?? work.find(item => item.who === "performer");
	return step?.statusId ?? null;
}

/** The pause is not part of the form: it has its own button here and in the app. Fields of older APIs stay out too. */
export function inputOf(automation: Automation): AutomationInput {
	const {
		maxParallel,
		maxPerProject,
		maxRunsPerDay,
		maxHeavy,
		heavyAuto,
		heavyMinutes,
		memoryGuard,
		agents,
		projects,
		pushMain,
		path,
		projectPaths,
		computerId,
		projectComputers,
		projectHelpers,
	} = automation;
	return {
		maxParallel,
		maxPerProject,
		maxRunsPerDay,
		maxHeavy: maxHeavy ?? 1,
		heavyAuto: heavyAuto ?? false,
		heavyMinutes: heavyMinutes ?? 60,
		memoryGuard: memoryGuard ?? false,
		agents: agents.map(({id, enabled, model, effort, mode, fallbackId}) => ({
			id,
			enabled,
			model,
			effort,
			mode,
			fallbackId: fallbackId ?? null,
		})),
		projects,
		pushMain: pushMain ?? [],
		path: path ?? [],
		projectPaths: projectPaths ?? {},
		computerId: computerId ?? null,
		projectComputers: projectComputers ?? {},
		projectHelpers: projectHelpers ?? {},
	};
}

/** Whether two forms would save the same: the order of projects, members, steps and paths means nothing. */
export function sameInput(a: AutomationInput, b: AutomationInput): boolean {
	const steps = (path: PathStep[]) =>
		[...path]
			.sort((x, y) => x.statusId.localeCompare(y.statusId))
			// Whom a step for the team falls to now is not a setting.
			.map(step => ({...step, agentId: step.who ? null : step.agentId, memberIds: [...step.memberIds].sort()}));
	const text = (input: AutomationInput) =>
		JSON.stringify({
			...input,
			projects: [...input.projects].sort(),
			pushMain: [...input.pushMain].sort(),
			projectComputers: Object.entries(input.projectComputers).sort(([x], [y]) => x.localeCompare(y)),
			projectHelpers: Object.entries(input.projectHelpers)
				.filter(([, list]) => list.length)
				.sort(([x], [y]) => x.localeCompare(y))
				.map(([id, list]) => [id, [...list].sort()]),
			path: steps(input.path),
			projectPaths: Object.keys(input.projectPaths)
				.sort()
				.map(id => [id, steps(input.projectPaths[id])]),
		});
	return text(a) === text(b);
}
