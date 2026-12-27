"use client";

import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Button} from "@/components/cast/button";
import {picked, sheet} from "@/components/cast/figures";
import {ToggleGroup, ToggleGroupItem} from "@/components/cast/toggle-group";
import {Link} from "@/components/navigation";
import {api, type Branch, type MainCommit, type Project, type ProjectBranches} from "@/lib/api";
import {MAIN_Y, branchMap, branchOrder, stateText, titleOf, toneOf, type BranchMap, type Line, type Scale, type Tone} from "@/lib/branches";
import {ago, formatDateTime} from "@/lib/format";
import {t} from "@/lib/language";
import {CommitLink} from "./measurements";
import {PageHeader} from "./page-header";
import {useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import rows from "./measurements.module.css";
import stats from "./project-stats.module.css";
import styles from "./branches.module.css";

/** A computer that went away tells nobody: the page asks again this often. */
const REFRESH_MS = 30_000;
/** Commits of the main branch shown at first, and with each press. */
const PAGE = 20;
/** Never the id of a line: git allows no such name. */
const MAIN = "..";

const badges: Record<Tone, "success" | "warning" | "secondary"> = {working: "success", waiting: "warning", open: "secondary", quiet: "secondary", merged: "secondary"};

/** The branches of a project: a map of what is open and how the work got to the main branch, and the commits of a chosen line. */
export function BranchesPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const project = ws.projects.find(item => item.id === projectId)!;
	const [state, setState] = useState<{data: ProjectBranches; now: number} | "loading" | "failed">("loading");
	const [scale, setScale] = useState<Scale>("week");
	const [openOnly, setOpenOnly] = useState(false);
	const [chosen, setChosen] = useState<string | null>(null);
	const details = useRef<HTMLElement>(null);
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

	const loaded = typeof state === "object" && state.data.read ? state : null;
	const branches = useMemo(
		() => (loaded ? branchOrder(loaded.data.branches.filter(branch => !openOnly || !branch.mergedAt), loaded.now) : []),
		[loaded, openOnly]
	);
	const map = useMemo(() => loaded && branchMap({commits: loaded.data.commits, branches}, scale, loaded.now), [loaded, branches, scale]);
	// Until one is chosen, or when the chosen one is gone: the first that goes on.
	const branch = chosen === MAIN ? undefined : (branches.find(item => item.id === chosen) ?? branches.find(item => !item.mergedAt));
	const id = branch?.id ?? MAIN;
	return (
		<>
			<PageHeader
				title={t("Branches")}
				description={t("What is open in the project now, and how the work got to the main branch.")}
				actions={
					loaded ? (
						<>
							<ToggleGroup value={[openOnly ? "open" : "all"]} onValueChange={([value]) => value && setOpenOnly(value === "open")} aria-label={t("Which branches")}>
								<ToggleGroupItem value="all">{t("All##branches")}</ToggleGroupItem>
								<ToggleGroupItem value="open">{t("Only open")}</ToggleGroupItem>
							</ToggleGroup>
							<ToggleGroup<Scale> className={styles.scale} value={[scale]} onValueChange={([value]) => value && setScale(value)} aria-label={t("Scale of the map")}>
								<ToggleGroupItem value="day">{t("Day")}</ToggleGroupItem>
								<ToggleGroupItem value="week">{t("Week")}</ToggleGroupItem>
								<ToggleGroupItem value="month">{t("Month")}</ToggleGroupItem>
							</ToggleGroup>
						</>
					) : null
				}
			/>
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
			) : !loaded || !map ? (
				<p className={app.muted}>
					{t("Nothing is known of the branches yet. They appear here once the Domovoi app on a computer with the project folder reads them. The folder must be a git repository.")}
				</p>
			) : (
				<>
					<Freshness read={loaded.data.read!} />
					<section className={styles.map} {...sheet} aria-label={t("Map of branches")}>
						<Map map={map} main={loaded.data.main} now={loaded.now} chosen={id} onChoose={setChosen} />
						<Legend />
					</section>
					<List
						main={loaded.data.main}
						branches={branches}
						now={loaded.now}
						chosen={id}
						onChoose={id => {
							setChosen(id);
							// They are far below a long list.
							details.current!.scrollIntoView({block: "start"});
						}}
					/>
					<section ref={details} className={styles.details} {...sheet} aria-live="polite">
						{branch ? (
							<Details key={branch.id} branch={branch} project={project} now={loaded.now} />
						) : (
							<MainDetails data={loaded.data} project={project} onChoose={setChosen} />
						)}
					</section>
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

function Map({map, main, now, chosen, onChoose}: {map: BranchMap; main: string; now: number; chosen: string; onChoose: (id: string) => void}) {
	const scroller = useRef<HTMLDivElement>(null);
	// What is going on now is on the right.
	useLayoutEffect(() => {
		scroller.current!.scrollLeft = map.width;
	}, [map.width]);
	const button = (id: string, label: string) => ({
		role: "button",
		tabIndex: 0,
		"aria-label": label,
		"aria-pressed": id === chosen,
		onClick: () => onChoose(id),
		onKeyDown: (event: KeyboardEvent) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			event.preventDefault();
			onChoose(id);
		},
	});
	const mainPath = `M0 ${MAIN_Y}H${map.now}`;
	return (
		<div ref={scroller} className={styles.scroller}>
			<svg width={map.width} height={map.height} role="group" aria-label={t("Map of branches")}>
				<g className={styles.axis} aria-hidden="true">
					{map.ticks.map(({x, label}) => (
						<g key={x}>
							<line x1={x} x2={x} y1={24} y2={map.height} />
							<text x={x} y={16}>
								{label}
							</text>
						</g>
					))}
					<line className={styles.now} x1={map.now} x2={map.now} y1={24} y2={map.height} />
					<text x={map.now + 14} y={16}>
						{t("now")}
					</text>
				</g>
				{/* The merged ones first, so that what goes on is drawn over them. */}
				{[...map.lines].reverse().map(line => (
					<Way key={line.branch.id} line={line} now={now} nowX={map.now} button={button(line.branch.id, `${titleOf(line.branch)}. ${stateText(line.branch, now)}`)} />
				))}
				<g className={styles.way} data-tone="main" {...button(MAIN, t("Main branch {name}", {name: main}))}>
					<path className={styles.touch} d={mainPath} />
					<path className={styles.line} d={mainPath} />
					{map.main.map(({x, tag}, i) => (
						<circle key={i} cx={x} cy={MAIN_Y} r={tag ? 6 : 4} data-tag={tag ? "" : undefined} />
					))}
					{map.main.map(({x, tag, shown}, i) =>
						shown ? (
							<text key={i} className={styles.tag} x={x} y={MAIN_Y - 13}>
								{tag}
							</text>
						) : null
					)}
					<text className={styles.name} x={map.now + 14} y={MAIN_Y + 5}>
						{main}
					</text>
				</g>
			</svg>
		</div>
	);
}

function Way({line, now, nowX, button}: {line: Line; now: number; nowX: number; button: object}) {
	const {branch, tone, y, path, rest, dots, label} = line;
	return (
		<g className={styles.way} data-tone={tone} {...button}>
			<title>{titleOf(branch)}</title>
			<path className={styles.touch} d={rest ? path + rest : path} />
			<path className={styles.line} d={path} />
			{rest ? <path className={styles.rest} d={rest} /> : null}
			{dots.map((x, i) => (
				<circle key={i} cx={x} cy={y} r={4} />
			))}
			{label ? (
				<text className={styles.label} data-end={label.end ? "" : undefined} x={label.x} y={y - 11}>
					{label.text}
				</text>
			) : null}
			{branch.mergedAt ? null : (
				<>
					<circle className={styles.end} cx={nowX} cy={y} r={6} />
					<text className={styles.state} x={nowX + 14} y={y + 5}>
						{stateText(branch, now)}
					</text>
				</>
			)}
		</g>
	);
}

function Legend() {
	const tones: [Tone, string][] = [
		["working", t("An agent is working")],
		["waiting", t("Waits for you")],
		["open", t("Open##branch")],
		["merged", t("Merged")],
	];
	return (
		<ul className={styles.legend}>
			{tones.map(([tone, label]) => (
				<li key={tone} data-tone={tone}>
					{label}
				</li>
			))}
		</ul>
	);
}

/** Instead of the map on a phone. */
function List({main, branches, now, chosen, onChoose}: {main: string; branches: Branch[]; now: number; chosen: string; onChoose: (id: string) => void}) {
	const row = (id: string, title: string, state: string, tone: string) => (
		<li key={id}>
			<button type="button" {...picked(id === chosen, "branch")} aria-pressed={id === chosen} onClick={() => onChoose(id)}>
				<span className={styles.mark} data-tone={tone} aria-hidden="true" />
				<span className={styles.title}>{title}</span>
				<span className={rows.quiet}>{state}</span>
			</button>
		</li>
	);
	return (
		<ul className={styles.list} {...sheet} aria-label={t("Branches")}>
			{row(MAIN, main, t("Main branch"), "main")}
			{branches.map(branch => row(branch.id, titleOf(branch), branch.mergedAt ? ago(branch.mergedAt) : stateText(branch, now), toneOf(branch, now)))}
		</ul>
	);
}

function Details({branch, project, now}: {branch: Branch; project: Project; now: number}) {
	const ws = useWorkspace();
	const {issue, name, computer, conflicts, commits} = branch;
	const tone = toneOf(branch, now);
	const facts = [
		branch.agent && tone !== "working" ? branch.agent.name : null,
		computer ? t("only on “{name}”", {name: computer.name}) : null,
		branch.mergedAt ? null : t("ahead of the main branch by {ahead}, behind by {behind}", {ahead: branch.ahead, behind: branch.behind}),
	].filter(Boolean);
	return (
		<>
			<div className={styles.head}>
				<h2 className={styles.h2}>{issue ? <Link href={`/w/${ws.slug}/issue/${issue.identifier}`}>{titleOf(branch)}</Link> : titleOf(branch)}</h2>
				<Badge variant={badges[tone]}>{stateText(branch, now)}</Badge>
			</div>
			<div className={`${rows.quiet} ${styles.facts}`}>
				{issue && name ? <code>{name}</code> : null}
				{facts.map(fact => (
					<span key={fact}>{fact}</span>
				))}
				{branch.mergedAt ? <time dateTime={branch.mergedAt}>{formatDateTime(branch.mergedAt)}</time> : null}
				{conflicts && !branch.mergedAt ? (
					conflicts.length ? (
						<span className={styles.conflict}>{t("Conflicts with the main branch: {files}", {files: conflicts.join(", ")})}</span>
					) : (
						<span className={styles.clean}>{t("Merges without conflicts")}</span>
					)
				) : null}
			</div>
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
			{branch.total > commits.length ? <p className={rows.quiet}>{t("And {n} older commit|And {n} older commits", {n: branch.total - commits.length})}</p> : null}
		</>
	);
}

function MainDetails({data, project, onChoose}: {data: ProjectBranches; project: Project; onChoose: (id: string) => void}) {
	const [shown, setShown] = useState(PAGE);
	const lines = new globalThis.Map(data.branches.map(branch => [branch.id, branch]));
	const from = ({branch: id}: MainCommit) => {
		const branch = id ? lines.get(id) : undefined;
		if (!branch) return null;
		const title = titleOf(branch);
		return (
			<button type="button" className={styles.from} title={title} onClick={() => onChoose(branch.id)}>
				{branch.issue?.identifier ?? title}
			</button>
		);
	};
	return (
		<>
			<div className={styles.head}>
				<h2 className={styles.h2}>{data.main}</h2>
				<Badge variant="secondary">{t("Main branch")}</Badge>
			</div>
			<ul className={styles.commits}>
				{data.commits.slice(0, shown).map(commit => (
					<li key={commit.sha}>
						<span>
							<CommitLink project={project} commit={commit} /> {commit.tag ? <Badge variant="secondary">{commit.tag}</Badge> : null} {from(commit)}
						</span>
						<time className={rows.quiet} dateTime={commit.landedAt}>
							{formatDateTime(commit.landedAt)}
						</time>
					</li>
				))}
			</ul>
			{data.commits.length > shown ? (
				<Button variant="outline" size="sm" className={stats.retry} onClick={() => setShown(shown + PAGE)}>
					{t("Show more")}
				</Button>
			) : null}
		</>
	);
}
