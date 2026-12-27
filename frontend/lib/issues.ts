import type {Comment, EvaluationReport, Issue, IssueKind, IssuePatch, Priority, ReviewRule} from "./api";
import {t} from "./language";

export const issueNames: Record<IssueKind, string> = {
	get task() { return t("Issue"); },
	get goal() { return t("Goal"); },
	get evaluation() { return t("Project evaluation"); },
	get measurement() { return t("Project measurement"); },
	get video() { return t("Video"); },
	get model() { return t("3D model"); },
	get animation() { return t("Animation"); },
	get set() { return t("Asset set"); },
	get asset() { return t("Asset"); },
	get reference() { return t("Reference"); },
	get post() { return t("Post"); },
	get article() { return t("Article"); },
	get deal() { return t("Deal"); },
};

// Older servers only mark videos, models and project assessments.
export function issueKind(issue: Pick<Issue, "kind" | "evaluateProject" | "video" | "model">): IssueKind {
	return issue.kind ?? (issue.video ? "video" : issue.model ? "model" : issue.evaluateProject ? "evaluation" : "task");
}

export function issuePage(issue: Pick<Issue, "kind" | "video" | "model" | "article" | "deal">) {
	return issue.video ? "video" : issue.article ? "article" : issue.deal ? "deal" : issue.model ? (issue.kind === "reference" ? "reference" : "model") : "issue";
}

const TITLE_LENGTH = 80;

const FILE_LINE = /^\s*!?\[.*\]\(attachment:[^)]*\)\s*$/;

/** What an issue written in one field is called until an agent writes it up: the start of its first words, or a file without any. */
export function draftTitle(text: string): string {
	const plain = (line: string) =>
		line
			.replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, "$1")
			.replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+/, "")
			.replace(/\*\*|`/g, "")
			.replace(/\\([\\[\]*<])/g, "$1")
			.trim();
	const lines = text.split("\n");
	const words = [...lines.filter(line => !FILE_LINE.test(line)), ...lines].map(plain).find(line => /[\p{L}\p{N}]/u.test(line));
	const letters = [...(words ?? text.trim())];
	if (letters.length <= TITLE_LENGTH) return letters.join("");
	return `${letters.slice(0, TITLE_LENGTH - 1).join("").replace(/\s+\S*$/, "")}…`;
}

/** What an issue still waits for: agents do not take it until these are closed. */
export function openBlockers(issue: Pick<Issue, "blockedBy">) {
	return (issue.blockedBy ?? []).filter(({status}) => status.type !== "completed" && status.type !== "canceled");
}

/** One change for many issues at once: from the menu of a status or for the chosen issues. */
export type BulkChange =
	| {statusId: string}
	| {priority: Priority}
	| {assigneeId: string | null}
	| {projectId: string | null}
	| {addLabel: string}
	| {removeLabel: string};

/**
 * The patch of each issue a bulk change touches. Issues that already have the value are left out, and so are
 * videos, models, articles and deals for the status, the assignee and the project: their own pages move them, as in the issue menu.
 */
export function bulkPatches(issues: Issue[], change: BulkChange) {
	const patches: {issue: Issue; patch: IssuePatch}[] = [];
	let locked = 0;
	for (const issue of issues) {
		const labelIds = issue.labels.map(label => label.id);
		const own = issuePage(issue) === "issue";
		let patch: IssuePatch | null;
		if ("statusId" in change) patch = issue.status.id === change.statusId ? null : change;
		else if ("priority" in change) patch = issue.priority === change.priority ? null : change;
		else if ("assigneeId" in change) patch = (issue.assignee?.id ?? null) === change.assigneeId ? null : change;
		else if ("projectId" in change) patch = (issue.project?.id ?? null) === change.projectId ? null : change;
		else if ("addLabel" in change) patch = labelIds.includes(change.addLabel) ? null : {labelIds: [...labelIds, change.addLabel]};
		else patch = !labelIds.includes(change.removeLabel) ? null : {labelIds: labelIds.filter(id => id !== change.removeLabel)};
		if (!patch) continue;
		if (!own && ("statusId" in patch || "assigneeId" in patch || "projectId" in patch)) locked++;
		else patches.push({issue, patch});
	}
	return {patches, locked};
}

/** The unseen are listed twice: in a group of their own and where they belong anyway. */
export function issueGroups(issues: Issue[]) {
	const waiting: Issue[] = [];
	const unseen: Issue[] = [];
	const goals: Issue[] = [];
	const regular: Issue[] = [];
	for (const issue of issues) {
		if (issue.unseen && !issue.questionId) unseen.push(issue);
		if (issue.questionId) waiting.push(issue);
		else if (issue.kind === "goal" && issue.status.type !== "completed" && issue.status.type !== "canceled") goals.push(issue);
		else regular.push(issue);
	}
	return {waiting, unseen, goals, regular};
}

export const reportNames: Record<EvaluationReport["kind"], string> = {
	get project() { return t("Project evaluation"); },
	get video() { return t("Brief evaluation"); },
	get video_check() { return t("Video analysis"); },
	get model() { return t("3D model evaluation"); },
	get build() { return t("Build evaluation"); },
	get review() { return t("Issue evaluation"); },
};

/** The headings of evaluation comments from the time they were in Russian and had no \`report\`. */
const oldReportNames: typeof reportNames = {
	project: "Оценка проекта",
	video: "Оценка брифа",
	video_check: "Анализ ролика",
	model: "Оценка 3D-модели",
	build: "Оценка сборки",
	review: "Оценка задачи",
};

/** Older evaluation comments have the Markdown generated by evaluations.rs only. */
export function readReport(comment: Pick<Comment, "evaluation" | "report" | "body" | "editedAt">): EvaluationReport | null {
	if (!comment.evaluation || comment.editedAt) return null;
	if (comment.report) return comment.report;
	const [heading, average, list, ...notes] = comment.body.split(/\r?\n\r?\n/);
	const kind = (Object.keys(oldReportNames) as EvaluationReport["kind"][]).find(key => heading.startsWith("**" + oldReportNames[key] + " · "));
	if (!kind || !average?.startsWith("Средний балл ") || !list) return null;
	const scores: EvaluationReport["scores"] = [];
	for (const line of list.split(/\r?\n/)) {
		const match = /^- \*\*(.+?) · (10|[0-9])\/10\*\* — (.+)$/.exec(line);
		if (!match) return null;
		scores.push({name: match[1], score: Number(match[2]), reason: match[3]});
	}
	if (scores.length < 3 || scores.length > 8) return null;
	if (notes[0]?.startsWith("В первую очередь стоит проверить «")) notes.shift();
	return {kind, scores, note: notes.join("\n\n")};
}

export function scoreTone(score: number) {
	return score > 8 ? "success" : score < 5 ? "danger" : "warning";
}

export function scoreSummary(scores: number[]) {
	const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
	const lowest = Math.min(...scores);
	return {average: average.toFixed(1), lowest, passed: lowest > 8};
}

/** A review is decided by the average, in tenths, or by each score against the project's bar, as the API decides it. */
export function reviewPassed(scores: number[], threshold: number, rule: ReviewRule = "average") {
	if (rule === "minimum") return scores.every(score => score * 10 >= Math.round(threshold * 10));
	const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
	return Math.round(average * 10) >= Math.round(threshold * 10);
}

export const scoreText = (value: number) => value.toFixed(1);
