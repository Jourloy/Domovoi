"use client";

import dynamic from "next/dynamic";
import {ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, PlusIcon, Trash2Icon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type ReactNode} from "react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {AtmosphereWindow} from "@/components/cast/window";
import {Button} from "@/components/cast/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/cast/dropdown-menu";
import {Empty, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {sheet} from "@/components/cast/figures";
import {Link, useRouter} from "@/components/navigation";
import {ApiError, api, errorText} from "@/lib/api";
import {
	analysisActivity,
	analysisGroups,
	analysisSteps,
	analysisWait,
	modes,
	projectFromIdea,
	readyAgents,
	type Analysis,
	type AnalysisMode,
	type AnalysisSummary,
} from "@/lib/analyses";
import {fileSize, formatDateTime, projectTypeNames} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {AnalysisArt} from "./analysis-art";
import {AnalysisResult} from "./analysis-result";
import {ArchiveNotice} from "./archive";
import {useAutomation} from "./automation";
import {BuildScene} from "./build-scene";
import {Confirm} from "./confirm";
import {useIssuesChanged} from "./create-issue";
import {PageHeader} from "./page-header";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./analyses.module.css";

const ProjectDialog = dynamic(() => import("./projects").then(module => module.ProjectDialog));

export function Availability({
	mode,
	skipDomains,
	hasFiles,
	agentId,
	projectId,
}: {
	mode: AnalysisMode;
	skipDomains?: boolean;
	hasFiles?: boolean;
	agentId?: string | null;
	projectId?: string | null;
}) {
	const {slug, isOwner} = useWorkspace();
	const [state] = useAutomation();
	const wait = state && analysisWait(state, mode, skipDomains, hasFiles, agentId, projectId);
	return wait ? (
		<p className={styles.notice}>
			{t("{wait} The request stays in the queue.", {wait})}{" "}
			{isOwner ? <Link href={`/w/${slug}/settings?tab=team`}>{t("Agent settings")}</Link> : null}
		</p>
	) : null;
}

function useAnalysisData<T extends Analysis | AnalysisSummary[]>(
	load: () => Promise<T>,
	removing = false
) {
	const [data, setData] = useState<T>();
	const [error, setError] = useState("");
	const [turn, setTurn] = useState(0);
	const finished = data && !Array.isArray(data) && data.finishedAt;
	const refresh = useCallback(() => {
		if (!finished && !removing) setTurn(n => n + 1);
	}, [finished, removing]);
	useIssuesChanged(refresh);
	// A tab can miss the completion event while the computer sleeps or the stream reconnects.
	const pending = Array.isArray(data) ? data.some(item => !item.finishedAt) : data && !finished;
	useEffect(() => {
		if (!pending) return;
		const timer = window.setInterval(refresh, 15000);
		window.addEventListener("focus", refresh);
		return () => {
			window.clearInterval(timer);
			window.removeEventListener("focus", refresh);
		};
	}, [pending, refresh]);
	useEffect(() => {
		let current = true;
		load().then(
			next => {
				if (current) {
					setData(next);
					setError("");
				}
			},
			cause => {
				if (!current) return;
				if (cause instanceof ApiError && cause.status === 404) setData(undefined);
				setError(errorText(cause, t("Could not load the analysis.")));
			}
		);
		return () => {
			current = false;
		};
	}, [load, turn]);
	const warning = error ? (
		<div className={app.chips}>
			<FieldError>{error}</FieldError>
			<Button variant="outline" onClick={refresh}>
				{t("Try again")}
			</Button>
		</div>
	) : null;
	/** Reads the report again even after it has ended: another agent may have resumed it. */
	const reload = useCallback(() => setTurn(n => n + 1), []);
	return {data, warning, reload};
}

export function FromAnalysis({id, children}: {id: string; children: (analysis: Analysis) => ReactNode}) {
	const {slug} = useWorkspace();
	const load = useCallback(() => api.analysis(slug, id), [slug, id]);
	const {data, warning} = useAnalysisData(load);
	const form = data && children(data);
	if (form) return form;
	return (
		<div className={app.stack}>
			<Link href={`/w/${slug}/analysis${data ? "/" + data.id : ""}`} className={styles.back}>
				<ArrowLeftIcon size={16} aria-hidden="true" /> {data ? t("Back to report") : t("All reports")}
			</Link>
			{warning ??
				(data ? (
					<FieldError>
						{t("The form cannot be filled in from this report. Check the selected report.")}
					</FieldError>
				) : (
					<p role="status">{t("Loading parameters…")}</p>
				))}
		</div>
	);
}

function status({stage, agentId}: AnalysisSummary) {
	if (stage === "done") return t("Ready");
	if (stage === "failed") return t("Not finished");
	const label = {...analysisSteps.idea, ...analysisSteps.market, ...analysisSteps.decision}[stage];
	return `${agentId ? t("In progress") : t("In queue")} · ${label}`;
}

export function Analyses() {
	const {slug, workspace} = useWorkspace();
	const load = useCallback(async () => (await api.analyses(slug)).analyses, [slug]);
	const {data, warning} = useAnalysisData(load);
	return (
		<div className={styles.page}>
			<PageHeader
				title={t("Analysis")}
				description={t("Current requests and finished reports.")}
				actions={
					<Button nativeButton={false} render={<Link href={`/w/${slug}/analysis/new`} />}>
						<PlusIcon aria-hidden="true" strokeWidth={1.5} />{" "}{t("New analysis")}
					</Button>
				}
			/>
			{warning}
			{!data && !warning ? <p role="status">{t("Loading reports…")}</p> : null}
			{data?.length === 0 ? (
				<Empty>
					<EmptyHeader>
						<AtmosphereIcon name="analytics" size={48} />
						<EmptyTitle>{t("No reports yet")}</EmptyTitle>
						<EmptyDescription>
							{t("Study a market, check an idea or work through a decision for your project.")}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : null}
			{analysisGroups(data ?? []).map(({key, title, items}) => (
				<section key={key} className={app.stack} aria-labelledby={`analyses-${key}`}>
					<h2 id={`analyses-${key}`} className={app.h2}>
						{title} <span className={styles.groupCount}>{items.length}</span>
					</h2>
					{key === "done" ? (
						<p className={app.muted}>
							{rich("After {n} day, finished reports move to the <a>archive</a>.|After {n} days, finished reports move to the <a>archive</a>.", {n: workspace.archive.archiveAfter, a: text => <Link href={`/w/${slug}/archive`}>{text}</Link>})}
						</p>
					) : null}
					<ul {...sheet} className={styles.list}>
						{items.map(item => (
							<li key={item.id}>
								<Link className={styles.history} href={`/w/${slug}/analysis/${item.id}`}>
									<div>
										<strong>{item.name}</strong>
										{item.focus ? (
											<span className={styles.historyFocus}>{item.focus}</span>
										) : null}
									</div>
									<span>
										{modes[item.mode ?? "idea"]} · {projectTypeNames[item.type]}
									</span>
									<span data-tone={item.stage}>{status(item)}</span>
									<span>{formatDateTime(item.createdAt)}</span>
									<ArrowRightIcon size={18} aria-hidden="true" />
								</Link>
							</li>
						))}
					</ul>
				</section>
			))}
		</div>
	);
}

/** The project a decision is about; other analyses have none. */
const projectOf = ({brief}: Analysis) => ("projectId" in brief ? brief.projectId : null);

/** Another agent goes on from the current stage; a report that failed starts it again. */
function AnalysisAgent({analysis, onSaved}: {analysis: Analysis; onSaved: () => void}) {
	const {slug, member} = useWorkspace();
	const id = useId();
	const [state] = useAutomation();
	const [choice, setChoice] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const failed = analysis.stage === "failed";
	const ready = state ? readyAgents(state, projectOf(analysis)).map(agent => agent.id) : [];
	const current = analysis.assigneeId ?? "";
	const value = choice ?? current;
	const options = current && !ready.includes(current) ? [current, ...ready] : ready;
	const save = async () => {
		setBusy(true);
		setError("");
		try {
			await api.setAnalysisAgent(slug, analysis.id, value || null);
			setChoice(undefined);
			onSaved();
		} catch (cause) {
			setError(errorText(cause, t("Could not change the agent. Try again.")));
		}
		setBusy(false);
	};
	return (
		<Field className={styles.agent}>
			<FieldLabel htmlFor={id}>{t("Agent")}</FieldLabel>
			<div className={app.chips}>
				<NativeSelect id={id} value={value} disabled={busy} onChange={event => setChoice(event.target.value)}>
					<NativeSelectOption value="">{t("Any available")}</NativeSelectOption>
					{options.map(agentId => (
						<NativeSelectOption key={agentId} value={agentId}>
							{member(agentId)?.name ?? t("Agent")}
						</NativeSelectOption>
					))}
				</NativeSelect>
				<Button
					variant={failed ? "default" : "outline"}
					disabled={busy || (!failed && value === current)}
					onClick={() => void save()}
				>
					{failed ? t("Continue analysis") : t("Change agent")}
				</Button>
			</div>
			{error ? <FieldError>{error}</FieldError> : null}
		</Field>
	);
}

function Progress({analysis, onChanged}: {analysis: Analysis; onChanged: () => void}) {
	const {stage} = analysis;
	const phases = analysisSteps[analysis.mode ?? "idea"];
	const agent = <AnalysisAgent analysis={analysis} onSaved={onChanged} />;
	if (stage === "failed")
		return (
			<div className={app.stack}>
				<p className={styles.notice} role="alert">
					{t("The agent could not finish this stage in two attempts. Choose another agent to continue from the same stage. The reason is in the log of the Domovoi app.")}
				</p>
				{agent}
			</div>
		);
	const skipDomains = !analysis.brief.mode && !analysis.brief.domain;
	const activity = analysisActivity(analysis, skipDomains);
	const index = Object.keys(phases).indexOf(stage);
	const phaseState = (i: number) => {
		if (i < index) return {icon: "ok", label: t("Done")} as const;
		if (i > index) return {icon: "clock", label: t("Up next")} as const;
		return activity
			? ({icon: "analytics", label: t("In progress")} as const)
			: ({icon: "timer", label: t("Waiting for an agent")} as const);
	};
	return (
		<div className={styles.progress}>
			<div className={styles.scene} role="status">
				{activity ? (
					<BuildScene
						activity={activity}
						assignee={null}
						fallback={<AnalysisArt mode={analysis.mode} />}
					/>
				) : (
					<>
						<AtmosphereIcon name="clock" size={64} motion="always" />
						<h2 className={app.h2}>{t("The request is in the queue")}</h2>
						<Availability
							mode={analysis.mode}
							skipDomains={skipDomains}
							hasFiles={!!analysis.attachments?.length}
							agentId={analysis.assigneeId}
							projectId={projectOf(analysis)}
						/>
					</>
				)}
			</div>
			<AtmosphereWindow title={t("Analysis progress")} titleAside={t("Stage {index} of 3", {index: index + 1})} padded>
				<ol className={styles.timeline}>
					{Object.values(phases).map((label, i) => {
						const state = phaseState(i);
						return (
							<li
								key={label}
								aria-current={i === index ? "step" : undefined}
								data-done={i < index || undefined}
							>
								<AtmosphereIcon
									name={state.icon}
									size={32}
									motion={i === index && activity ? "always" : "never"}
								/>
								<div>
									<strong>{label}</strong>
									<p className={app.muted}>{state.label}</p>
								</div>
							</li>
						);
					})}
				</ol>
			</AtmosphereWindow>
			<p className={app.muted}>
				{t("The report opens automatically. You can close this tab and return to the report from the list. Keep Domovoi running on your computer.")}
			</p>
			{agent}
		</div>
	);
}

function CreateProject({analysis}: {analysis: Analysis}) {
	const {slug} = useWorkspace();
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const initial = projectFromIdea(analysis, slug);
	if (!initial) return null;
	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger render={<Button />}>
					{t("Create project")}{" "}<ChevronDownIcon aria-hidden="true" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<DropdownMenuItem onClick={() => setOpen(true)}>{t("Regular project")}</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => router.push(`/w/${slug}/projects/new?analysis=${analysis.id}`)}
					>
						{t("With agents")}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			{open ? (
				<ProjectDialog
					open
					initial={initial}
					onClose={() => setOpen(false)}
					onSaved={project => {
						setOpen(false);
						router.push(`/w/${slug}/projects/${project.id}`);
					}}
				/>
			) : null}
		</>
	);
}

export function AnalysisPage({id}: {id: string}) {
	const {slug} = useWorkspace();
	const load = useCallback(() => api.analysis(slug, id), [slug, id]);
	const router = useRouter();
	const [removing, setRemoving] = useState(false);
	const {data, warning, reload} = useAnalysisData(load, removing);
	const [removeError, setRemoveError] = useState("");
	async function remove() {
		setRemoving(true);
		setRemoveError("");
		try {
			await api.deleteAnalysis(slug, id);
			router.replace(`/w/${slug}/analysis`);
		} catch (cause) {
			setRemoveError(errorText(cause, t("Could not delete the report.")));
			setRemoving(false);
		}
	}
	const mode = data?.mode ?? "idea";
	const newAnalysis = `/w/${slug}/analysis/new?from=${id}`;
	const source = data && !data.brief.mode && data.brief.source;
	return (
		<div className={styles.page}>
			<title>{data ? t("{name} · Analysis · Domovoi", {name: data.name}) : t("Analysis · Domovoi")}</title>
			<Link className={styles.back} href={`/w/${slug}/analysis`}>
				<ArrowLeftIcon size={16} aria-hidden="true" />{" "}{t("All reports")}
			</Link>
			{warning}
			{data ? (
				<>
					<PageHeader
						title={data.name}
						description={`${modes[mode]} · ${projectTypeNames[data.type]} · ${data.sections ? t("Report from") : t("Requested on")} ${formatDateTime(data.finishedAt ?? data.createdAt)}`}
						actions={
							<>
								{data.finishedAt ? (
									<>
										<Button
											variant="outline"
											nativeButton={false}
											render={<Link href={newAnalysis} />}
										>
											{t("New analysis from this one")}
										</Button>
										<CreateProject analysis={data} />
									</>
								) : null}
								<Confirm
									trigger={
										<Button
											variant="ghost"
											className={styles.remove}
											disabled={removing}
										>
											<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
											{t("Delete report")}
										</Button>
									}
									title={t("Delete this report?")}
									description={t("The request, the results and all attachments will be deleted for everyone in the workspace. This cannot be undone. Projects and other reports will stay.")}
									action={t("Delete report")}
									onConfirm={() => void remove()}
								/>
							</>
						}
					/>
					{data.deletesAt ? (
						<ArchiveNotice what={t("Report")} kind="analyses" id={id} name={data.name} deletesAt={data.deletesAt} onRestored={reload} />
					) : null}
					{removeError ? <FieldError>{removeError}</FieldError> : null}
					{!data.sections && data.brief.mode === "decision" ? (
						<p className={styles.question}>{data.brief.change}</p>
					) : null}
					{data.sections ? (
						<>
							<span className={app.srOnly} role="status">
								{t("The report is ready")}
							</span>
							<AnalysisResult analysis={data} newAnalysis={newAnalysis} />
						</>
					) : (
						<Progress analysis={data} onChanged={reload} />
					)}
					{data.attachments?.length ? (
						<section>
							<h2 className={app.h2}>{t("Attachments")}</h2>
							<ul className={styles.files}>
								{data.attachments.map(file => (
									<li key={file.id}>
										{file.downloadUrl ? (
											<a href={file.downloadUrl}>{file.fileName}</a>
										) : (
											<span>{t("{fileName} (file unavailable)", {fileName: file.fileName})}</span>
										)}
										<span className={app.muted}>{fileSize(file.size)}</span>
									</li>
								))}
							</ul>
						</section>
					) : null}
					<details className={styles.brief}>
						<summary>
							{mode === "decision"
								? t("Initial data")
								: mode === "market"
									? t("Research parameters")
									: t("Original idea")}
						</summary>
						{data.brief.mode === "market" ? (
							<p>
								{data.brief.topic} · {data.brief.platform || t("Various platforms")}
							</p>
						) : data.brief.mode === "decision" ? (
							<>
								<p>
									<b>{t("Project.")}</b> {data.brief.project.name}
								</p>
								{data.brief.project.description ? (
									<p>{data.brief.project.description}</p>
								) : null}
								{data.brief.current ? (
									<p>
										<b>{t("How it works now.")}</b> {data.brief.current}
									</p>
								) : null}
							</>
						) : (
							<p>{data.brief.idea}</p>
						)}
						{data.brief.focus ? <p>{data.brief.focus}</p> : null}
						{source ? (
							<p>
								<Link
									href={`/w/${slug}/analysis/${source.marketId}#niche-${source.niche}`}
								>
									{source.context ? t("Niche from the market analysis — {title}", {title: source.context.direction.title}) : t("Niche from the market analysis")}
								</Link>
							</p>
						) : null}
					</details>
				</>
			) : !warning ? (
				<p role="status">{t("Opening the report…")}</p>
			) : null}
		</div>
	);
}
