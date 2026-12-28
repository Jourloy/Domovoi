"use client";

import {useCallback, useEffect, useState, type ReactNode} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {Button} from "@jourloy/00/cast/button";
import {sheet} from "@jourloy/00/cast/figures";
import {Link} from "@/components/navigation";
import {api, type Branch, type BranchCommit, type Project, type ProjectBranches} from "@/lib/api";
import {history, openBranches, stateText, titleOf, toneOf, type Day, type Entry, type Tone} from "@/lib/branches";
import {ago, count, formatDateTime, today} from "@/lib/format";
import {perLanguage, t} from "@/lib/language";
import {CommitLink} from "./measurements";
import {PageHeader} from "./page-header";
import {useIssuesChanged} from "./create-issue";
import {UserAvatar} from "./icons";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import rows from "./measurements.module.css";
import stats from "./project-stats.module.css";
import styles from "./branches.module.css";

/** A computer that went away tells nobody: the page asks again this often. */
const REFRESH_MS = 30_000;
/** Days of the history shown at first, and with each press. */
const DAYS = 7;
/** A day with more entries is shown in part. */
const ENTRIES = 8;

/** Commits drawn on a branch; the words beside it tell how many there are. */
const TICKS = 8;

const badges: Record<Tone, "success" | "warning" | "secondary"> = {working: "success", waiting: "warning", open: "secondary", quiet: "secondary", merged: "secondary"};
const dayName = perLanguage(locale => new Intl.DateTimeFormat(locale, {weekday: "long", day: "numeric", month: "long"}));
const clock = perLanguage(locale => new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hourCycle: "h23"}));

/** The branches of a project as a tree: the main branch is the trunk, what goes on now is on top, and under it, day by day, the work that got there. */
export function BranchesPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const project = ws.projects.find(item => item.id === projectId)!;
	const [state, setState] = useState<{data: ProjectBranches; now: number} | "loading" | "failed">("loading");
	const load = useCallback(async () => {
		try {
			setState({data: await api.branches(ws.slug, projectId), now: Date.now()});
		} catch {
			// A failed refresh keeps what is shown.
			setState(current => (typeof current === "object" ? current : "failed"));
		}
	}, [ws.slug, projectId]);
	useEffect(() => {
		void load();
		const timer = setInterval(load, REFRESH_MS);
		return () => clearInterval(timer);
	}, [load]);
	useIssuesChanged(load);

	return (
		<>
			<PageHeader title={t("Branches")} description={t("What is open in the project now, and how the work got to the main branch.")} />
			{state === "loading" ? (
				<div aria-busy="true" aria-label={t("Loading branches")}>
					<Skeleton className={rows.skeleton} />
				</div>
			) : state === "failed" ? (
				<>
					<p className={app.muted}>{t("Could not load the branches.")}</p>
					<Button variant="outline" className={stats.retry} onClick={() => void load()}>
						{t("Try again")}
					</Button>
				</>
			) : !state.data.read ? (
				<p className={app.muted}>
					{t("Nothing is known of the branches yet. They appear here once the Domovoi app on a computer with the project folder reads them. The folder must be a git repository.")}
				</p>
			) : (
				<>
					<Freshness read={state.data.read} />
					<Tree data={state.data} project={project} now={state.now} />
				</>
			)}
		</>
	);
}

function Freshness({read}: {read: NonNullable<ProjectBranches["read"]>}) {
	const {name, online} = read.computer;
	const text = !online
		? t("“{name}” is offline. This is what it knew {when}.", {name, when: ago(read.at)})
		: !read.reached
			? t("The git server does not answer “{name}”, so its branches may be out of date.", {name})
			: null;
	return text ? <p className={app.muted}>{text}</p> : null;
}

function Tree({data, project, now}: {data: ProjectBranches; project: Project; now: number}) {
	const [shown, setShown] = useState(DAYS);
	const open = openBranches(data.branches, now);
	const days = history(data);
	return (
		<section className={styles.tree} {...sheet} aria-label={t("Map of branches")}>
			<div className={styles.trunk} {...atmosphereCastProps("foil", {group: "trunk", plain: true, radius: 4})} aria-hidden="true" />
			<div className={styles.top}>
				<strong {...flag}>{data.main}</strong>
				<span className={rows.quiet}>{t("Main branch")}</span>
			</div>
			<section className={styles.day}>
				<h2 className={styles.h2}>{t("Now")}</h2>
				{open.length ? (
					<ul className={styles.entries}>
						{open.map(branch => (
							<Work key={branch.id} branch={branch} project={project} now={now} />
						))}
					</ul>
				) : (
					<p className={styles.none}>{t("No open branches: all the work is in the main branch.")}</p>
				)}
			</section>
			{days.slice(0, shown).map(day => (
				<Past key={day.day} day={day} project={project} now={now} />
			))}
			{days.length > shown ? (
				<Button variant="outline" size="sm" className={styles.more} onClick={() => setShown(shown + DAYS)}>
					{t("Earlier days")}
				</Button>
			) : null}
		</section>
	);
}

/** What grows out of the trunk: the name of the main branch and the versions. */
const flag = {className: styles.flag, ...atmosphereCastProps("foil", {group: "trunk", plain: true, radius: 8})};

function Past({day: {day, merged, entries}, project, now}: {day: Day; project: Project; now: number}) {
	const [all, setAll] = useState(false);
	// For a few more lines a button is not worth it.
	const cut = all || entries.length <= ENTRIES + 4 ? entries.length : ENTRIES;
	return (
		<section className={styles.day}>
			<h2 className={styles.h2}>
				<time dateTime={day}>{day === today(new Date(now)) ? t("Today") : dayName().format(new Date(`${day}T00:00`))}</time>
				{merged ? <span className={rows.quiet}>{count(merged, ["branch merged", "branches merged"])}</span> : null}
			</h2>
			<ul className={styles.entries}>
				{entries.slice(0, cut).map(entry => (
					<Happened key={entry.id} entry={entry} alone={entries.length === 1} project={project} now={now} />
				))}
			</ul>
			{cut < entries.length ? (
				<Button variant="outline" size="sm" className={styles.more} onClick={() => setAll(true)}>
					{t("Show {n} more", {n: entries.length - cut})}
				</Button>
			) : null}
		</section>
	);
}

/** `alone`: nothing else happened that day, so its commits are shown at once. */
function Happened({entry, alone, project, now}: {entry: Entry; alone: boolean; project: Project; now: number}) {
	if (entry.kind === "branch") return <Work branch={entry.branch} project={project} now={now} />;
	if (entry.kind === "release")
		return (
			<li className={styles.release}>
				<strong {...flag}>{entry.commit.tag}</strong>
				<span className={styles.title}>{entry.commit.subject}</span>
				<time className={styles.meta} dateTime={entry.commit.landedAt}>
					{clock().format(new Date(entry.commit.landedAt))}
				</time>
			</li>
		);
	const {commits} = entry;
	return (
		<Unfolding
			tone="direct"
			unfolded={alone}
			twig={<i className={styles.knot} aria-hidden="true" />}
			title={count(commits.length, ["commit right in the main branch", "commits right in the main branch"])}
			meta={null}
		>
			<Commits commits={commits} project={project} />
		</Unfolding>
	);
}

function Work({branch, project, now}: {branch: Branch; project: Project; now: number}) {
	const {issue, agent, conflicts, mergedAt, total, commits} = branch;
	const tone = toneOf(branch, now);
	return (
		<Unfolding
			tone={tone}
			twig={<Twig commits={commits.length} merged={Boolean(mergedAt)} tip={agent ? <UserAvatar user={agent} size="sm" /> : null} />}
			title={
				<>
					{issue ? <span className={styles.number}>{issue.identifier}</span> : null}
					{titleOf(branch)}
				</>
			}
			meta={
				mergedAt ? (
					<>
						<span>{count(total, ["commit", "commits"])}</span>
						<time dateTime={mergedAt}>{clock().format(new Date(mergedAt))}</time>
					</>
				) : (
					<>
						{conflicts?.length ? <span className={styles.conflict}>{t("Conflicts")}</span> : null}
						<Badge variant={badges[tone]}>{stateText(branch, now)}</Badge>
					</>
				)
			}
		>
			<Facts branch={branch} tone={tone} />
			<Commits commits={commits} project={project} />
			{total > commits.length ? <p className={rows.quiet}>{t("And {n} older commit|And {n} older commits", {n: total - commits.length})}</p> : null}
		</Unfolding>
	);
}

/** A line of the tree. Pressed, it unfolds into its commits. */
function Unfolding({tone, unfolded = false, twig, title, meta, children}: {tone: Tone | "direct"; unfolded?: boolean; twig: ReactNode; title: ReactNode; meta: ReactNode; children: ReactNode}) {
	const [open, setOpen] = useState(unfolded);
	return (
		<li className={styles.work} data-tone={tone} data-open={open ? "" : undefined}>
			<button type="button" className={styles.line} aria-expanded={open} onClick={() => setOpen(!open)}>
				{twig}
				<span className={styles.title}>{title}</span>
				<span className={styles.meta}>{meta}</span>
			</button>
			{open ? <div className={styles.inside}>{children}</div> : null}
		</li>
	);
}

/**
 * A branch: a mark a commit, whoever did the work sits at its end. A merged one has grown together with the trunk, an open one
 * comes out of it as a line of its own.
 */
function Twig({commits, merged, tip}: {commits: number; merged: boolean; tip: ReactNode}) {
	return (
		<span className={styles.twig} aria-hidden="true">
			{merged ? null : (
				<svg className={styles.bend} width="20" height="16" shapeRendering="crispEdges">
					<path d="M0 14h4v-4h4v-4h4v-4h8" />
				</svg>
			)}
			<span className={merged ? styles.grown : styles.way} {...atmosphereCastProps(merged && "foil", {group: "trunk", plain: true, radius: 4})}>
				{Array.from({length: Math.min(commits, TICKS)}, (_, i) => (
					<i key={i} />
				))}
			</span>
			{tip}
		</span>
	);
}

function Facts({branch, tone}: {branch: Branch; tone: Tone}) {
	const ws = useWorkspace();
	const {issue, name, agent, computer, conflicts, mergedAt, ahead, behind} = branch;
	const facts = [
		agent && tone !== "working" ? agent.name : null,
		computer ? t("only on “{name}”", {name: computer.name}) : null,
		mergedAt ? null : t("ahead of the main branch by {ahead}, behind by {behind}", {ahead, behind}),
	].filter(Boolean);
	return (
		<div className={`${rows.quiet} ${styles.facts}`}>
			{issue ? <Link href={`/w/${ws.slug}/issue/${issue.identifier}`}>{t("Open issue")}</Link> : null}
			{issue && name ? <code>{name}</code> : null}
			{facts.map(fact => (
				<span key={fact}>{fact}</span>
			))}
			{conflicts && !mergedAt ? (
				conflicts.length ? (
					<span className={styles.conflict}>{t("Conflicts with the main branch: {files}", {files: conflicts.join(", ")})}</span>
				) : (
					<span className={styles.clean}>{t("Merges without conflicts")}</span>
				)
			) : null}
		</div>
	);
}

function Commits({commits, project}: {commits: BranchCommit[]; project: Project}) {
	return (
		<ul className={styles.commits}>
			{commits.map(commit => (
				<li key={commit.sha}>
					<span>
						<CommitLink project={project} commit={commit} />
					</span>
					<time className={rows.quiet} dateTime={commit.at}>
						{formatDateTime(commit.at)}
					</time>
				</li>
			))}
		</ul>
	);
}
