import {perLanguage, t} from "./language";

/** The page "Now": what the computers with the tray app are doing this very moment (`backend/src/live.rs`). */

/** `id` is DOM-12, DOM-12#2 for a part of a 3D model, or the report's id for an analysis. */
export type LiveJob = {id: string; title: string; agentId: string; kind: string; projectId: string | null};
export type LiveRun = LiveJob & {
	seconds: number;
	/** It only waits for a heavy slot. */
	waits: boolean;
	stopping: boolean;
	/** It can be told to wrap up, or has been; nothing for the runs that cannot and from an older app. */
	wrapUp?: "ready" | "asked" | null;
	/** The last lines of its log; empty for those who are not owners. */
	lines: string[];
};
export type QueueState = "next" | "waits" | "paused" | "no_folder" | "blocked" | "agent_limit" | "daily_limit" | "project_limit" | "memory" | "elsewhere" | "home" | "unfit";
export type QueuedJob = LiveJob & {state: QueueState};
/** One computer of the workspace and what its app has told. */
export type Told = {id: string; live: Live};
/** `computers`: those that can start it, the one that is closest to it first. */
export type SharedJob = QueuedJob & {computers: string[]};
export type HeavyProgram = {
	job: string;
	program: string;
	/** It takes every slot. */
	exclusive: boolean;
	/** How many slots it takes or waits for; `null` from an older app. */
	slots: number | null;
	seconds: number;
	/** Minutes it may run; `null` while it waits. */
	limit: number | null;
};
export type Live = {
	/** Percent and bytes; `null` is what the system does not tell. */
	load: {cpu: number; cores: number; memoryUsed: number; memoryTotal: number; swap: number | null; gpu: number | null};
	heavy: {
		slots: number;
		/** How many there would be without other programs; `null` when the owner sets the number. */
		most: number | null;
		/** What other programs have taken so that there are fewer slots now. */
		shortOf: "memory" | "cpu" | "gpu" | null;
		/** The next program has its slots and waits for free memory. */
		lowMemory: boolean;
		running: HeavyProgram[];
		waiting: HeavyProgram[];
	};
	running: LiveRun[];
	/** The first of those that wait, in the order they will be taken. */
	queue: QueuedJob[];
	queueTotal: number;
	runsToday: number;
};
export type LiveCommand = {action: "stop" | "wrapUp" | "start"; job: string};
/** A command the page has sent and the computer has not carried out yet. */
export type Asked = LiveCommand & {computer: string; at: number};

/** The app looks at the site first, so a start takes longer than a stop. */
const PATIENCE_MS = 30_000;

export const queueStates: Record<QueueState, {label: string; tone: "success" | "warning" | "outline"}> = {
	next: {get label() { return t("Next##in the queue"); }, tone: "success"},
	waits: {get label() { return t("Queued"); }, tone: "outline"},
	paused: {get label() { return t("Paused"); }, tone: "warning"},
	no_folder: {get label() { return t("No folder"); }, tone: "warning"},
	blocked: {get label() { return t("Blocked"); }, tone: "outline"},
	agent_limit: {get label() { return t("Agent limit"); }, tone: "warning"},
	daily_limit: {get label() { return t("Daily limit"); }, tone: "warning"},
	project_limit: {get label() { return t("Project limit"); }, tone: "warning"},
	memory: {get label() { return t("Low memory"); }, tone: "warning"},
	elsewhere: {get label() { return t("On another computer"); }, tone: "outline"},
	home: {get label() { return t("Waits for its computer"); }, tone: "outline"},
	unfit: {get label() { return t("Needs another computer"); }, tone: "outline"},
};

/** Of what several computers say of one issue the first in this list counts: any of them may take it. */
const NEAREST: QueueState[] = [
	"next", "waits", "memory", "project_limit", "agent_limit", "daily_limit", "blocked", "paused", "home", "no_folder", "unfit", "elsewhere",
];

/** The queue all computers take from: an issue is there once, and not at all as soon as one of them has it. */
export function sharedQueue(told: Told[]): SharedJob[] {
	const taken = new Set(told.flatMap(({live}) => live.running.map(run => run.id)));
	const queue: (SharedJob & {states: Map<string, QueueState>})[] = [];
	for (const {id: computer, live} of told) {
		// An issue only this computer has goes right after the one it follows there.
		let at = 0;
		for (const job of live.queue) {
			// An older app still tells of what others work on.
			if (taken.has(job.id) || job.state === "elsewhere") continue;
			const known = queue.findIndex(item => item.id === job.id);
			if (known < 0) queue.splice(at++, 0, {...job, computers: [], states: new Map([[computer, job.state]])});
			else {
				queue[known].states.set(computer, job.state);
				at = known + 1;
			}
		}
	}
	return queue.map(({states, ...job}) => {
		const near = [...states].sort(([, a], [, b]) => NEAREST.indexOf(a) - NEAREST.indexOf(b));
		return {...job, state: near[0][1], computers: near.filter(([, state]) => state !== "no_folder" && state !== "unfit").map(([id]) => id)};
	});
}

export function jobHref(slug: string, job: Pick<LiveJob, "id" | "kind">): string {
	if (job.kind === "analysis") return `/w/${slug}/analysis/${job.id}`;
	return `/w/${slug}/issue/${job.id.split("#")[0]}`;
}

/** Why the agent has stopped: its comment without the signature and the advice how to answer. */
export function stopReason(body: string): string {
	return body
		.split("\n\n")[0]
		.replace(/^Domovoi: (.*? Last reason: )?/, "")
		.replace(/ Reply here to have it go on\.$/, "");
}

/** The commands still on their way, and those a computer has left without an answer. */
export function sortAsked(asked: Asked[], told: Told[], now = Date.now()): {waiting: Asked[]; lost: Asked[]} {
	const open = asked.filter(({action, job, computer}) => {
		const live = told.find(item => item.id === computer)?.live;
		if (!live) return true;
		if (action === "start") return live.queue.some(item => item.id === job);
		const run = live.running.find(item => item.id === job);
		return run && !run.stopping && (action === "stop" || run.wrapUp === "ready");
	});
	return {
		waiting: open.filter(item => now - item.at < PATIENCE_MS),
		lost: open.filter(item => now - item.at >= PATIENCE_MS),
	};
}

const gigabytes = perLanguage(locale => new Intl.NumberFormat(locale, {maximumFractionDigits: 1}));
export const formatGigabytes = (bytes: number) => gigabytes().format(bytes / 1024 ** 3);

/** How many slots the running programs take. */
export const takenSlots = ({slots, running}: Live["heavy"]) =>
	running.reduce((sum, item) => sum + (item.slots ?? (item.exclusive ? slots : 1)), 0);

export const programName = (program: string) => program.replace(/\.exe$/i, "");
