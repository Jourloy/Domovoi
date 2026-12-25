import type {AnalysisSummary} from "./analyses";
import type {IssueKind} from "./api";
import type {LabelLook} from "./labels";
import {count, formatDate} from "./format";
import {t} from "./language";

/** In days: when closed issues and finished reports go to the archive, and how long everything stays there. */
export type ArchiveTerms = {archiveAfter: number; deleteAfter: number};
export const archiveLimits = {archiveAfter: 30, deleteAfter: 180} satisfies ArchiveTerms;

export type ArchiveKind = "projects" | "issues" | "analyses";
type Kept = {id: string; deletesAt: string};
export type Archive = {
	/** `issueCount`: issues, videos and 3D models that come back or go with the project. */
	projects: (Kept & LabelLook & {name: string; issueCount: number})[];
	issues: (Kept & {identifier: string; kind: IssueKind; title: string; project: string | null})[];
	analyses: (AnalysisSummary & Kept)[];
};
export type ArchiveItem =
	| ({list: "projects"} & Archive["projects"][number])
	| ({list: "issues"} & Archive["issues"][number])
	| ({list: "analyses"} & Archive["analyses"][number]);

/** One list of everything or of one kind; what was archived last comes first. */
export function archiveItems(archive: Archive, only: ArchiveKind | "all"): ArchiveItem[] {
	const items: ArchiveItem[] = [
		...archive.projects.map(item => ({list: "projects" as const, ...item})),
		...archive.issues.map(item => ({list: "issues" as const, ...item})),
		...archive.analyses.map(item => ({list: "analyses" as const, ...item})),
	];
	return items
		.filter(item => only === "all" || item.list === only)
		.sort((a, b) => Date.parse(b.deletesAt) - Date.parse(a.deletesAt));
}

export const days = (value: number) => count(value, ["day", "days"]);

/** The API deletes once an hour, and a report that is still read stays longer than its date. */
export const deletionText = (deletesAt: string, now = Date.now()) =>
	Date.parse(deletesAt) > now ? t("Will be deleted {date}", {date: formatDate(deletesAt)}) : t("Will be deleted soon");
