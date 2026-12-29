"use client";

import {CheckIcon, DownloadIcon, Maximize2Icon, PencilIcon, PlusIcon, RotateCcwIcon, Trash2Icon, XIcon} from "lucide-react";
import {Fragment, useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode} from "react";
import {Button, OnFoil} from "@jourloy/00/cast/button";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {main, sheet} from "@jourloy/00/cast/figures";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from "@jourloy/00/cast/dropdown-menu";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {FieldError} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {
	ApiError,
	api,
	errorText,
	type Activity,
	type Comment,
	type Issue,
	type IssueBrief,
	type IssuePatch,
	type IssueRun,
	type Label,
	type Priority,
} from "@/lib/api";
import {articleStageNames} from "@/lib/articles";
import {dealStageNames} from "@/lib/deals";
import {givable, teamOf} from "@/lib/roles";
import {ago, formatDateTime, formatDay, priorityNames, statusesFor} from "@/lib/format";
import {issueKind, issueNames, issuePage, openBlockers, readReport, reportNames} from "@/lib/issues";
import {rich, t} from "@/lib/language";
import {modelStageNames} from "@/lib/models";
import {scheduleText} from "@/lib/recurrences";
import {runKindNames} from "@/lib/runs";
import {stageNames} from "@/lib/videos";
import {BlockersPicker} from "./blockers-picker";
import {CommentSurface} from "./comment-surface";
import {Confirm} from "./confirm";
import {announceIssuesChanged, useCreateIssue, useIssuesChanged} from "./create-issue";
import {StatusMark, UserAvatar, WaitingIcon} from "./icons";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {ReportCards} from "./evaluation-report";
import {ArchiveNotice} from "./archive";
import {GoalSteps, IssueMark, LightMark} from "./issue-kind";
import {ConfirmDeleteIssue, downloadIssue} from "./issue-menu";
import {Markdown} from "./markdown";
import {MentionTextarea} from "./mention-textarea";
import {AssigneePicker, DueDatePicker, LabelsPicker, PriorityPicker, ProjectPicker, StatusPicker} from "./pickers";
import {PostPanel} from "./post-panel";
import {AskedOf, Requests} from "./requests";
import {RequirementsPicker, RequirementsTrouble} from "./requirements-picker";
import {RolePicker} from "./role-picker";
import {RunOutcome} from "./run-outcome";
import {IssueBuilds} from "./test-builds";
import {useRoles} from "./use-roles";
import {useAppearance, usePageProject, useWorkspace} from "./workspace";
import draft from "./draft-files.module.css";
import styles from "./issue.module.css";

type Loaded = {issue: Issue; children: IssueBrief[]};

/**
 * An issue on its own page, or beside a list with `onClose`: there the properties stand in a row under the title,
 * and the button by the path opens the issue on its own page.
 */
export function IssueView({identifier, onClose}: {identifier: string; onClose?: () => void}) {
	const panel = Boolean(onClose);
	const ws = useWorkspace();
	const router = useRouter();
	const create = useCreateIssue();
	const [state, setState] = useState<Loaded | "loading" | "missing" | "failed">("loading");
	const [comments, setComments] = useState<Comment[]>([]);
	const [activity, setActivity] = useState<Activity[]>([]);

	const load = useCallback(async () => {
		try {
			const [loaded, commentList, activityList] = await Promise.all([
				api.issue(ws.slug, identifier),
				api.comments(ws.slug, identifier),
				api.activity(ws.slug, identifier),
			]);
			setState(loaded);
			setComments(commentList.comments);
			setActivity(activityList.activity);
		} catch (cause) {
			setState(current =>
				cause instanceof ApiError && cause.status === 404 ? "missing" : typeof current === "object" ? current : "failed"
			);
		}
	}, [ws.slug, identifier]);

	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load, identifier);
	// The tray app and old links know only the address of an issue.
	const loadedIssue = typeof state === "object" ? state.issue : null;
	const [roles] = useRoles();
	const team = teamOf(roles?.roles ?? [], loadedIssue?.project?.id ?? null);
	usePageProject(loadedIssue?.project?.id, !panel);
	const buildProject = ws.projects.find(project => project.build?.identifier === identifier);
	const page = loadedIssue && issuePage(loadedIssue);
	const ownPage = page === "issue" ? null : page;
	useEffect(() => {
		// The build of a project is shown on the project page; beside a list it is an issue like the others.
		if (buildProject && !panel) router.replace(`/w/${ws.slug}/projects/${buildProject.id}${window.location.hash}`);
		// Beside a list the page of the list stays in the history.
		else if (ownPage && panel) router.push(`/w/${ws.slug}/${ownPage}/${identifier}`);
		else if (ownPage) router.replace(`/w/${ws.slug}/${ownPage}/${identifier}${window.location.hash}`);
	}, [buildProject, ownPage, router, ws.slug, identifier, panel]);
	useEffect(() => {
		const onFocus = () => void load();
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [load]);

	// A finished issue is marked until the viewer opens it. The page may be in a background tab: nobody looks at it yet.
	const statusId = loadedIssue?.status.id;
	useEffect(() => {
		if (!statusId) return;
		const see = () => {
			if (document.visibilityState === "visible") api.seeIssue(ws.slug, identifier).catch(() => {});
		};
		see();
		document.addEventListener("visibilitychange", see);
		return () => document.removeEventListener("visibilitychange", see);
	}, [ws.slug, identifier, statusId]);

	const patch = useCallback(
		async (change: IssuePatch) => {
			if (typeof state !== "object") return false;
			try {
				const {issue} = await api.updateIssue(ws.slug, state.issue.identifier, change);
				setState(current => (typeof current === "object" ? {...current, issue} : current));
				announceIssuesChanged();
				return true;
			} catch (cause) {
				toast.add({title: errorText(cause, t("Could not change the issue.")), type: "error"});
				return false;
			}
		},
		[state, ws.slug]
	);

	if (state === "loading" || ownPage || (buildProject && !panel)) {
		return (
			<div className={styles.skeleton} aria-busy="true" aria-label={t("Loading issue")}>
				<Skeleton className={styles.skeletonTitle} />
				<Skeleton className={styles.skeletonBody} />
			</div>
		);
	}
	if (state === "missing" || state === "failed") {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{state === "missing" ? t("Issue not found") : t("Could not load the issue")}</EmptyTitle>
					<EmptyDescription>
						{state === "missing" ? t("It was deleted, or the number is wrong.") : t("The service did not respond. The issue has not changed.")}
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					{state === "failed" ? <Button onClick={() => void load()}>{t("Try again")}</Button> : null}
					<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/my`} />}>
						{t("Go to my issues")}
					</Button>
				</EmptyContent>
			</Empty>
		);
	}

	const {issue, children} = state;
	const project = issue.project ? (ws.projects.find(item => item.id === issue.project?.id) ?? issue.project) : null;

	const question = comments.find(comment => comment.id === issue.questionId);
	const asked = issue.requests?.find(request => request.state === "asked");
	/** What has been asked of other roles is in a list of its own. */
	const own = children.filter(child => !issue.requests?.some(request => request.issues.some(item => item.id === child.id)));
	const kind = issueKind(issue);
	const goal = kind === "goal";
	const blockers = openBlockers(issue);
	const completed = ws.statuses.find(status => status.type === "completed");
	const latest = kind === "evaluation" ? comments.findLast(comment => comment.evaluation) : null;
	const report = latest && readReport(latest);
	const removeLabel = goal ? t("Delete goal") : t("Delete issue");
	const remove = (
		<ConfirmDeleteIssue
			identifier={issue.identifier}
			goal={goal}
			trigger={
				<Button variant="ghost" size={panel ? "icon-sm" : "sm"} className={styles.danger} aria-label={removeLabel} title={removeLabel}>
					<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
					{panel ? null : removeLabel}
				</Button>
			}
			onDeleted={onClose ?? (() => router.replace(`/w/${ws.slug}/issues`))}
		/>
	);

	const download = (
		<Button
			variant="ghost"
			size={panel ? "icon-sm" : "sm"}
			className={styles.download}
			aria-label={t("Download Markdown")}
			title={t("Download Markdown")}
			onClick={() => void downloadIssue(ws.slug, issue.identifier)}
		>
			<DownloadIcon aria-hidden="true" strokeWidth={1.5} />
			{panel ? null : t("Download Markdown")}
		</Button>
	);

	const client = issue.client;
	/** The page of a contact is opened in a project. */
	const clientProject = client?.deal?.projectId ?? issue.project?.id;
	const crumbs = (
		<nav className={styles.crumbs} aria-label={t("Breadcrumbs")}>
			<Link href={`/w/${ws.slug}/issues`}>{t("Issues")}</Link>
			<span aria-hidden="true">/</span>
			<span>{issue.identifier}</span>
			{kind === "evaluation" || kind === "measurement" || kind === "post" ? <span>· {issueNames[kind]}</span> : goal ? <span>{t("· Goal")}</span> : null}
			{!panel ? <a {...atmosphereCastProps("foil", {radius: 8})} href="#properties" className={styles.jump}>{t("Properties")}</a> : null}
			{issue.parent ? (
				<>
					<span aria-hidden="true">·</span>
					<span>
						{t("sub-issue of")}{" "}
						<Link href={`/w/${ws.slug}/issue/${issue.parent.identifier}`}>
							{issue.parent.identifier} {issue.parent.title}
						</Link>
					</span>
				</>
			) : null}
			{blockers.length ? (
				<>
					<span aria-hidden="true">·</span>
					<span>
						{t("blocked by")}{" "}
						{blockers.map((blocker, index) => (
							<Fragment key={blocker.id}>
								{index ? ", " : null}
								<Link href={`/w/${ws.slug}/issue/${blocker.identifier}`}>
									{blocker.identifier} {blocker.title}
								</Link>
							</Fragment>
						))}
					</span>
				</>
			) : null}
		</nav>
	);
	const properties = (
		<dl className={panel ? styles.propsRow : styles.props}>
			<dt>{t("Status")}</dt>
			<dd>
				<StatusPicker
					statuses={statusesFor(ws.statuses, ws.projects.find(item => item.id === issue.project?.id), issue.status.id)}
					value={issue.status}
					onChange={status => void patch({statusId: status.id})}
				/>
			</dd>
			<dt>{t("Priority")}</dt>
			<dd>
				<PriorityPicker value={issue.priority} onChange={priority => void patch({priority})} />
			</dd>
			{typeof issue.light === "boolean" ? (
				<>
					<dt>{t("Load")}</dt>
					<dd className={styles.load} title={t("An agent sets the load on the computer during triage or before it starts work")}>
						{issue.light ? <LightMark /> : t("Normal")}
					</dd>
				</>
			) : null}
			<dt>{t("Assignee")}</dt>
			<dd>
				<AssigneePicker members={ws.members} value={issue.assignee} onChange={assigneeId => void patch({assigneeId})} />
			</dd>
			{!goal && (issue.role || givable(team).length) ? (
				<>
					<dt>{t("Role")}</dt>
					<dd>
						<RolePicker team={team} value={issue.role} onChange={role => void patch({role})} />
					</dd>
				</>
			) : null}
			<dt>{t("Labels")}</dt>
			<dd>
				<LabelsPicker
					labels={ws.labels}
					value={issue.labels}
					onChange={labelIds => void patch({labelIds})}
					onCreate={async (name): Promise<Label> => {
						const {label} = await api.createLabel(ws.slug, {name});
						await ws.reload();
						return label;
					}}
				/>
			</dd>
			<dt>{t("Project")}</dt>
			<dd>
				<ProjectPicker projects={ws.projects} value={project} onChange={projectId => void patch({projectId})} />
			</dd>
			{client ? (
				<>
					<dt>{t("Client")}</dt>
					<dd className={styles.client}>
						{client.contact && clientProject ? (
							<Link href={`/w/${ws.slug}/contacts/${client.contact.id}?project=${clientProject}`}>{client.contact.name}</Link>
						) : (
							client.contact?.name
						)}
						{client.deal ? (
							<Link href={`/w/${ws.slug}/deal/${client.deal.identifier}`}>
								{client.deal.identifier} {client.deal.title}
							</Link>
						) : null}
						<Button variant="ghost" size="sm" onClick={() => void patch({contactId: null})}>
							{t("Remove client")}
						</Button>
					</dd>
				</>
			) : null}
			{goal ? null : (
				<>
					<dt>{t("Waits for")}</dt>
					<dd>
						<BlockersPicker
							value={issue.blockedBy ?? []}
							onChange={chosen => void patch({blockedByIds: chosen.map(item => item.id)})}
							issue={issue.identifier}
							projectId={issue.project?.id ?? null}
						/>
					</dd>
					{/* An older API does not know them. */}
					{issue.requires ? (
						<>
							<dt>{t("Computer")}</dt>
							<dd>
								<RequirementsPicker value={issue.requires} onChange={requires => void patch({requires})} />
								<RequirementsTrouble requires={issue.requires} projectId={issue.project?.id ?? null} />
							</dd>
						</>
					) : null}
				</>
			)}
			<dt>{t("Due date")}</dt>
			<dd>
				<DueDatePicker value={issue.dueDate} onChange={dueDate => void patch({dueDate})} />
			</dd>
			{issue.recurrence ? (
				<>
					<dt>{t("Recurring")}</dt>
					<dd>
						<Link href={`/w/${ws.slug}/recurring`} className={styles.repeat}>
							{scheduleText(issue.recurrence.schedule)}
						</Link>
					</dd>
				</>
			) : null}
		</dl>
	);

	return (
		<div className={panel ? styles.panel : styles.layout}>
			<article className={styles.main} aria-labelledby="issue-title">
				{panel ? (
					<div className={styles.panelHead}>
						{crumbs}
						<div className={styles.panelActions}>
							{remove}
							{download}
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label={t("Open full screen")}
								title={t("Open full screen")}
								nativeButton={false}
								render={<Link href={`/w/${ws.slug}/issue/${issue.identifier}`} />}
							>
								<Maximize2Icon aria-hidden="true" strokeWidth={1.5} />
							</Button>
							<Button variant="ghost" size="icon-sm" aria-label={t("Close issue")} title={t("Close")} onClick={onClose}>
								<XIcon aria-hidden="true" strokeWidth={1.5} />
							</Button>
						</div>
					</div>
				) : (
					crumbs
				)}
				{issue.deletesAt ? (
					<ArchiveNotice what={issueNames[kind]} kind="issues" id={issue.id} name={issue.title} deletesAt={issue.deletesAt} />
				) : null}
				{question && asked && !question.retry ? (
					<AskedOf request={asked} question={question} identifier={issue.identifier} />
				) : question ? (
					<Question question={question} identifier={issue.identifier}>
						{kind === "task" && question.author.kind === "app" ? (
							<PassOn issue={issue} from={question.author.id} onPass={statusId => void patch({statusId})} />
						) : null}
					</Question>
				) : null}
				<TitleEditor label={goal ? t("Goal title") : t("Issue title")} title={issue.title} onSave={title => patch({title})} />
				{panel ? properties : null}
				{goal ? (
					<section {...sheet} className={styles.goal} aria-label={t("Goal progress")}>
						<div className={styles.goalState}>
							<IssueMark kind="goal" />
							{issue.status.type === "completed" ? t("Goal reached") : issue.status.type === "canceled" ? t("Goal canceled") : t("Active goal")}
						</div>
						<GoalSteps progress={issue.goalProgress} />
						{completed && issue.status.type !== "completed" && issue.status.type !== "canceled" ? (
							<Button size="sm" variant="outline" onClick={() => void patch({statusId: completed.id})}>
								<CheckIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Mark as reached")}
							</Button>
						) : null}
					</section>
				) : null}
				{report && latest ? (
					<section className={styles.section} aria-labelledby="report-title" id="report">
						<div className={styles.sectionHeader}>
							<h2 id="report-title" className={styles.h2}>{t("Evaluation results")}</h2>
							<a href={`#comment-${latest.id}`} className={styles.muted}>
								{latest.author.name || t("Evaluator")} · {formatDateTime(latest.createdAt)}
							</a>
						</div>
						<ReportCards report={report} />
					</section>
				) : kind === "evaluation" && !latest ? (
					<p className={styles.muted}>{t("Scores and explanations for each criterion will appear here once the evaluator sends the report.")}</p>
				) : null}
				{kind === "measurement" && project ? (
					<p className={styles.muted}>
						{rich("The agent measures the project metrics and compares them with the previous measurement. The numbers stay in <a>“Measurements”</a> even if you delete the issue.", {a: text => <Link href={`/w/${ws.slug}/measurements/${project.id}`}>{text}</Link>})}
					</p>
				) : null}
				<TextEditor
					identifier={issue.identifier}
					text={issue.description}
					words={{
						label: goal ? t("Expected result") : t("Issue description"),
						empty: goal ? t("Describe how to check the result.") : kind === "evaluation" ? t("Evaluation of the whole project") : kind === "measurement" ? t("Regular measurement of the listed metrics") : t("No description yet."),
						add: goal ? t("Describe the result") : t("Add description"),
						edit: t("Edit description"),
						save: t("Save description"),
						placeholder: goal ? t("How will you know the goal is reached?") : t("What needs to be done and how to check it. Markdown works."),
					}}
					onSave={description => patch({description})}
				/>
				{kind === "post" ? <PostPanel identifier={issue.identifier} /> : null}
				<IssueBuilds identifier={issue.identifier} />

				{issue.requests?.length ? <Requests requests={issue.requests} /> : null}

				<section className={styles.section} aria-labelledby="subissues-title">
					<div className={styles.sectionHeader}>
						<h2 id="subissues-title" className={styles.h2}>
							{goal ? t("Steps to the goal") : t("Sub-issues")}
						</h2>
						<Button
							variant="outline"
							onClick={() =>
								create({
									projectId: issue.project?.id ?? null,
									parent: {id: issue.id, identifier: issue.identifier},
								})
							}
						>
							<PlusIcon aria-hidden="true" strokeWidth={1.5} />
							{goal ? t("Add step") : t("Add sub-issue")}
						</Button>
					</div>
					{own.length ? (
						<ul className={styles.children}>
							{own.map(child => (
								<li key={child.id}>
									<StatusMark status={child.status} statuses={ws.statuses} />
									<span className={styles.identifier}>{child.identifier}</span>
									<Link href={`/w/${ws.slug}/issue/${child.identifier}`}>{child.title}</Link>
								</li>
							))}
						</ul>
					) : (
						<p className={styles.muted}>{goal ? t("Add the first step. Every step also appears in the issue list.") : t("No sub-issues.")}</p>
					)}
				</section>

				<Discussion
					issue={issue}
					comments={comments}
					activity={activity}
					onChanged={load}
					created={goal ? t("goal created") : t("issue created")}
					featuredReport={report ? latest?.id : undefined}
				/>
			</article>

			{panel ? null : (
				<aside id="properties" {...atmosphereCastProps("paper", {radius: 12, rigid: true})} className={styles.side} aria-label={t("Issue properties")}>
					{properties}
					<p className={styles.facts}>
						{issue.creator.kind === "app" ? rich("Created by {name} (agent) <time>{ago}</time>, updated <time2>{ago2}</time2>.", {name: issue.creator.name || t("a member"), time: text => <time dateTime={issue.createdAt} title={formatDateTime(issue.createdAt)}>{text}</time>, ago: ago(issue.createdAt), time2: text => <time dateTime={issue.updatedAt} title={formatDateTime(issue.updatedAt)}>{text}</time>, ago2: ago(issue.updatedAt)}) : rich("Created by {name} <time>{ago}</time>, updated <time2>{ago2}</time2>.", {name: issue.creator.name || t("a member"), time: text => <time dateTime={issue.createdAt} title={formatDateTime(issue.createdAt)}>{text}</time>, ago: ago(issue.createdAt), time2: text => <time dateTime={issue.updatedAt} title={formatDateTime(issue.updatedAt)}>{text}</time>, ago2: ago(issue.updatedAt)})}
					</p>
					{download}
					{remove}
				</aside>
			)}
		</div>
	);
}

/** An agent's question above the issue: it leads to the comment or takes the question off. */
/** Another agent takes an issue from its own status: the issue goes there, and the question is dropped with the move. */
function PassOn({issue, from, onPass}: {issue: Issue; from: string; onPass: (statusId: string) => void}) {
	const ws = useWorkspace();
	const others = statusesFor(ws.statuses, ws.projects.find(item => item.id === issue.project?.id)).flatMap(status => {
		const agent = status.agentId && status.agentId !== from && status.id !== issue.status.id ? ws.member(status.agentId) : undefined;
		return agent ? [{agent, statusId: status.id}] : [];
	});
	if (!others.length) return null;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>{t("Replace agent")}</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				{others.map(({agent, statusId}) => (
					<DropdownMenuItem key={agent.id} onClick={() => onPass(statusId)}>
						<UserAvatar user={agent} size="sm" />
						{agent.name}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function Question({
	question,
	identifier,
	children,
}: {
	question: Comment;
	identifier: string;
	/** Other ways out than an answer. */
	children?: ReactNode;
}) {
	const ws = useWorkspace();
	const [retrying, setRetrying] = useState(false);
	const retry = async () => {
		setRetrying(true);
		try {
			await api.retryStopped(ws.slug, [question.issueId]);
			announceIssuesChanged();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not start the agent again.")), type: "error"});
		} finally {
			setRetrying(false);
		}
	};
	const dismiss = async () => {
		try {
			await api.dismissQuestion(ws.slug, identifier);
			announceIssuesChanged();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not dismiss the question.")), type: "error"});
		}
	};
	return (
		<OnFoil value={true}>
			<section {...main} className={styles.question} aria-labelledby="question-title">
				<WaitingIcon />
				<p>
					<strong id="question-title">
						{question.author.name || t("An agent")} {question.retry ? t("has stopped.") : t("is waiting for your answer.")}
					</strong>{" "}
					{question.retry ? (
						<>
							{rich("Retry when the cause is fixed, or reply under its comment to tell it more. <a>All stopped agents</a>", {a: text => <Link href={`/w/${ws.slug}/now`}>{text}</Link>})}
						</>
					) : question.parentId ? (
						t("Mention the agent with @ in your reply.")
					) : (
						t("Reply under the question, or mention the agent with @ in a new comment.")
					)}
				</p>
				{question.retry && ws.isHuman ? (
					<Button size="sm" disabled={retrying} aria-busy={retrying || undefined} onClick={() => void retry()}>
						<RotateCcwIcon aria-hidden="true" strokeWidth={1.5} />
						{retrying ? t("Retrying") : t("Retry")}
					</Button>
				) : null}
				<Button
					variant={question.retry ? "outline" : undefined}
					size="sm"
					nativeButton={false}
					render={<a href={`#comment-${question.id}`} />}
				>
					{question.retry ? t("Go to comment") : t("Go to question")}
				</Button>
				{children}
				<Button variant="outline" size="sm" onClick={() => void dismiss()}>
					{t("No answer needed")}
				</Button>
			</section>
		</OnFoil>
	);
}

export function TitleEditor({
	label,
	title,
	fallback,
	onSave,
}: {
	label: string;
	title: string;
	/** Stands in for an empty title; without it the title must not be empty. */
	fallback?: string;
	onSave: (title: string) => Promise<boolean>;
}) {
	const [editing, setEditing] = useState(false);
	const [value, setValue] = useState(title);
	const inputId = useId();

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const next = value.trim();
		if ((!next && !fallback) || next === title) {
			setEditing(false);
			return;
		}
		if (await onSave(next)) setEditing(false);
	};

	if (editing) {
		return (
			<form className={styles.titleForm} onSubmit={submit}>
				<label htmlFor={inputId} className={styles.srOnly}>
					{label}
				</label>
				<Input
					id={inputId}
					value={value}
					maxLength={255}
					autoFocus
					onChange={event => setValue(event.target.value)}
					onKeyDown={event => {
						if (event.key === "Escape") setEditing(false);
					}}
				/>
				<Button type="submit">
					{t("Save")}
				</Button>
				<Button type="button" variant="outline" onClick={() => setEditing(false)}>
					{t("Cancel")}
				</Button>
			</form>
		);
	}
	return (
		<div className={styles.titleRow}>
			<h1 id="issue-title" className={styles.title}>
				{title || fallback}
			</h1>
			<Button
				variant="ghost"
				size="icon"
				aria-label={t("Edit title")}
				onClick={() => {
					setValue(title);
					setEditing(true);
				}}
			>
				<PencilIcon aria-hidden="true" strokeWidth={1.5} />
			</Button>
		</div>
	);
}

/** A Markdown text of an issue while it is edited in place, with the files put into it. */
function TextForm({
	identifier,
	text,
	label,
	save: saveLabel,
	placeholder,
	rows,
	required = false,
	onSave,
	onClose,
}: {
	identifier: string;
	text: string;
	label: string;
	save: string;
	placeholder?: string;
	rows: number;
	required?: boolean;
	onSave: (text: string) => Promise<boolean>;
	onClose: () => void;
}) {
	const [value, setValue] = useState(text);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const drafts = useDraftFiles({text: value, onTextChange: setValue, identifier});
	const id = useId();
	const blocked = busy || drafts.uploading || (required && !value.trim());

	const save = async () => {
		if (blocked) return;
		setError(drafts.trouble);
		if (drafts.trouble) return;
		setBusy(true);
		const saved = value === text || (await onSave(drafts.finalText()));
		setBusy(false);
		if (saved) onClose();
	};

	return (
		<div ref={drafts.zone} className={styles.descriptionForm} onPaste={drafts.onPaste}>
			<label htmlFor={id} className={styles.srOnly}>
				{label}
			</label>
			<Textarea
				ref={drafts.field}
				id={id}
				className={drafts.dropping ? draft.dropping : undefined}
				value={value}
				rows={rows}
				autoFocus
				placeholder={placeholder}
				onChange={event => setValue(event.target.value)}
				onKeyDown={event => {
					if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void save();
				}}
			/>
			<DraftFiles drafts={drafts} />
			{error ? <FieldError>{error}</FieldError> : null}
			<div className={styles.formActions}>
				<Button disabled={blocked} aria-busy={busy || undefined} onClick={() => void save()}>
					{drafts.uploading ? t("Uploading files") : saveLabel}
				</Button>
				<Button variant="outline" onClick={onClose}>
					{t("Cancel")}
				</Button>
			</div>
		</div>
	);
}

/** A long Markdown text that is read here and edited in place. */
export function TextEditor({
	identifier,
	text,
	words,
	onSave,
}: {
	/** The issue that gets the files of the text. */
	identifier: string;
	text: string;
	words: {label: string; empty: string; add: string; edit: string; save: string; placeholder: string};
	onSave: (text: string) => Promise<boolean>;
}) {
	const [editing, setEditing] = useState(false);

	if (editing) {
		return (
			<TextForm
				identifier={identifier}
				text={text}
				label={words.label}
				save={words.save}
				placeholder={words.placeholder}
				rows={12}
				onSave={onSave}
				onClose={() => setEditing(false)}
			/>
		);
	}
	return (
		<div className={styles.description}>
			{text.trim() ? <Markdown text={text} /> : <p className={styles.muted}>{words.empty}</p>}
			<Button variant="outline" onClick={() => setEditing(true)}>
				<PencilIcon aria-hidden="true" strokeWidth={1.5} />
				{text.trim() ? words.edit : words.add}
			</Button>
		</div>
	);
}

/** Of videos, 3D models, articles and deals: the stages that share a key are the ones nothing moves to, or have the same name. */
const stageName = (stage: string) => ({...dealStageNames, ...articleStageNames, ...stageNames, ...modelStageNames} as Record<string, string>)[stage] ?? stage;

function activityText(entry: Activity, created: string): string {
	const day = (value: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDay(value) : value);
	const change = (name: string, show = (value: string) => value) =>
		entry.from && entry.to
			? `${name}: ${show(entry.from)} → ${show(entry.to)}`
			: entry.to
				? `${name}: ${show(entry.to)}`
				: `${name}: —`;
	const priority = (value: string) => priorityNames[Number(value) as Priority] ?? value;
	switch (entry.kind) {
		case "created":
			return created;
		case "title":
			return t("title: “{from}” → “{to}”", {from: entry.from ?? "", to: entry.to ?? ""});
		case "description":
			return t("description changed");
		case "status":
			return change(t("status"));
		case "priority":
			return change(t("priority"), priority);
		case "assignee":
			return entry.to ? t("assignee: {to}", {to: entry.to}) : t("assignee removed");
		case "role":
			return entry.to ? t("role: {to}", {to: entry.to}) : t("role removed");
		case "labels":
			return entry.to ? t("labels: {to}", {to: entry.to}) : t("labels removed");
		case "project":
			return entry.to ? t("project: {to}", {to: entry.to}) : t("removed from the project");
		case "parent":
			return entry.to ? t("sub-issue of {to}", {to: entry.to}) : t("no longer a sub-issue");
		case "due_date":
			return entry.to ? t("due date: {day}", {day: day(entry.to)}) : t("due date removed");
		case "stage":
			return t("stage: {name}", {name: stageName(entry.to ?? "")});
		case "version":
			return t("version {to} uploaded", {to: entry.to});
		case "light":
			return entry.to === "light" ? t("load: light") : t("load: normal");
		case "blockers":
			return entry.to ? t("blocked by {to}", {to: entry.to}) : t("no longer blocked by other issues");
		case "client":
			return entry.to ? t("client: {to}", {to: entry.to}) : t("client removed");
		case "requires":
			return entry.to ? t("computer: {to}", {to: entry.to}) : t("computer: any");
	}
}

type TimelineItem = {at: string; activity?: Activity; run?: IssueRun; thread?: {root: Comment; replies: Comment[]}};

export function Discussion({
	issue,
	comments,
	activity,
	onChanged,
	created = t("issue created"),
	folded = false,
	newestFirst = false,
	featuredReport,
}: {
	issue: Pick<Issue, "identifier" | "questionId">;
	comments: Comment[];
	activity: Activity[];
	onChanged: () => Promise<void>;
	/** The first entry of the history. */
	created?: string;
	/** The field of a new comment opens on request: the page asks for another text now. */
	folded?: boolean;
	/** Put the composer and recent threads first in a dedicated discussion tab. */
	newestFirst?: boolean;
	featuredReport?: string;
}) {
	const ws = useWorkspace();
	const {identifier} = issue;
	const [runs, setRuns] = useState<IssueRun[]>([]);
	const loadRuns = useCallback(async () => {
		// The discussion does without them: an API older than this page gives none.
		const loaded = await api.issueRuns(ws.slug, identifier).catch(() => null);
		if (loaded) setRuns(loaded.runs);
	}, [ws.slug, identifier]);
	useEffect(() => {
		void loadRuns();
	}, [loadRuns]);
	useIssuesChanged(loadRuns, identifier);

	const items = useMemo<TimelineItem[]>(() => {
		const roots = comments.filter(comment => !comment.parentId);
		const threads = roots.map(root => ({
			at: root.createdAt,
			thread: {root, replies: comments.filter(comment => comment.parentId === root.id)},
		}));
		// A run without a comment here is a part of the history, which some pages leave out.
		const alone = activity.length ? runs.filter(run => !comments.some(comment => comment.id === run.commentId)) : [];
		return [
			...activity.map(entry => ({at: entry.createdAt, activity: entry})),
			...alone.map(run => ({at: run.endedAt, run})),
			...threads,
		].sort((a, b) =>
			newestFirst ? b.at.localeCompare(a.at) : a.at.localeCompare(b.at)
		);
	}, [comments, activity, runs, newestFirst]);

	const composer = <CommentForm key={String(folded)} issue={issue} onSent={onChanged} compact={folded} />;
	return (
		<section className={styles.section} aria-labelledby="discussion-title">
			<h2 id="discussion-title" className={newestFirst ? styles.srOnly : styles.h2}>
				{t("Discussion")}
			</h2>
			{newestFirst ? composer : null}
			<ol className={styles.timeline}>
				{items.map(item =>
					item.activity ? (
						<li key={item.activity.id} className={styles.event}>
							<UserAvatar user={item.activity.actor} size="sm" />
							<span>
								<strong>{item.activity.actor.name || t("Member")}</strong> · {activityText(item.activity, created)} ·{" "}
								<time dateTime={item.activity.createdAt} title={formatDateTime(item.activity.createdAt)}>
									{ago(item.activity.createdAt)}
								</time>
							</span>
						</li>
					) : item.run ? (
						<li key={item.run.id} className={`${styles.event} ${styles.runEvent}`}>
							<UserAvatar user={item.run.agent} size="sm" />
							<span>
								<strong>{item.run.agent.name || t("Agent")}</strong> · {(runKindNames[item.run.kind] ?? t("Run")).toLowerCase()} ·{" "}
								<time dateTime={item.run.endedAt} title={formatDateTime(item.run.endedAt)}>
									{ago(item.run.endedAt)}
								</time>
							</span>
							<RunOutcome run={item.run} />
						</li>
					) : item.thread ? (
						<li key={item.thread.root.id} {...sheet} className={styles.thread}>
							<CommentItem
								issue={issue}
								comment={item.thread.root}
								run={runs.find(run => run.commentId === item.thread?.root.id)}
								featured={item.thread.root.id === featuredReport}
								asks={item.thread.root.id === issue.questionId}
								onChanged={onChanged}
							/>
							{item.thread.replies.map(reply => (
								<CommentItem
									key={reply.id}
									issue={issue}
									comment={reply}
									run={runs.find(run => run.commentId === reply.id)}
									asks={reply.id === issue.questionId}
									onChanged={onChanged}
									reply
								/>
							))}
							<CommentForm issue={issue} parent={item.thread.root} onSent={onChanged} compact />
						</li>
					) : null
				)}
			</ol>
			{newestFirst ? null : composer}
		</section>
	);
}

function CommentItem({
	issue,
	comment,
	run,
	asks,
	onChanged,
	reply = false,
	featured = false,
}: {
	issue: Pick<Issue, "identifier">;
	comment: Comment;
	/** The run the agent left the comment in. */
	run?: IssueRun;
	/** The comment waits for an answer from people. */
	asks: boolean;
	onChanged: () => Promise<void>;
	reply?: boolean;
	featured?: boolean;
}) {
	const ws = useWorkspace();
	const own = comment.author.id === ws.viewer.id;
	const report = readReport(comment);
	const look = useAppearance(comment.author.id);
	const [editing, setEditing] = useState(false);

	const save = async (body: string) => {
		try {
			await api.updateComment(ws.slug, comment.id, body);
			await onChanged();
			return true;
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not save the comment.")), type: "error"});
			return false;
		}
	};
	const remove = async () => {
		try {
			await api.deleteComment(ws.slug, comment.id);
			await onChanged();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not delete the comment.")), type: "error"});
		}
	};

	return (
		<CommentSurface look={look} className={reply ? styles.reply : ""} waiting={asks} id={`comment-${comment.id}`}>
			<div className={styles.commentHead}>
				<UserAvatar user={comment.author} size="sm" />
				<strong>{comment.author.name || t("Member")}</strong>
				{comment.author.kind === "app" ? <span className={styles.agentTag}>{t("agent")}</span> : null}
				<time dateTime={comment.createdAt} title={formatDateTime(comment.createdAt)} className={styles.muted}>
					{ago(comment.createdAt)}
				</time>
				{comment.editedAt ? <span className={styles.muted}>{t("· edited")}</span> : null}
				{asks ? <span className={styles.asks}>{t("waiting for an answer")}</span> : null}
				<span className={styles.commentActions}>
					{own && !editing ? (
						<Button variant="ghost" size="xs" onClick={() => setEditing(true)}>
							{t("Edit")}
						</Button>
					) : null}
					{own || ws.isOwner ? (
						<Confirm
							trigger={
								<Button variant="ghost" size="xs">
									{t("Delete")}
								</Button>
							}
							title={t("Delete comment?")}
							description={
								reply
									? t("The comment will be deleted for good.")
									: t("The comment and its replies will be deleted for good.")
							}
							action={t("Delete")}
							onConfirm={() => void remove()}
						/>
					) : null}
				</span>
			</div>
			{editing ? (
				<TextForm
					identifier={issue.identifier}
					text={comment.body}
					label={t("Comment text")}
					save={t("Save")}
					rows={4}
					required
					onSave={save}
					onClose={() => setEditing(false)}
				/>
			) : report ? (
				<>
					{featured ? <a href="#report">{t("Go to the evaluation results")}</a> : (
						<>
							<strong>{reportNames[report.kind]}</strong>
							<ReportCards report={report} />
						</>
					)}
					<details className={styles.original}>
						<summary>{t("Original report")}</summary>
						<Markdown text={comment.body} tone="reply" mentions={comment.mentions?.map(agent => agent.name)} />
					</details>
				</>
			) : (
				<Markdown
					text={comment.body}
					tone={own ? "ui" : "reply"}
					// An API older than this page gives no mentions.
					mentions={comment.mentions?.map(agent => agent.name)}
				/>
			)}
			{run ? <RunOutcome run={run} /> : null}
		</CommentSurface>
	);
}

function CommentForm({
	issue,
	parent,
	onSent,
	compact = false,
}: {
	issue: Pick<Issue, "identifier">;
	parent?: Comment;
	onSent: () => Promise<void>;
	compact?: boolean;
}) {
	const ws = useWorkspace();
	const parentId = parent?.id;
	const replyLabel = parent?.author.kind === "app" ? t("Reply to the agent") : t("Reply");
	const hasAgents = ws.members.some(member => member.kind === "app");
	const [open, setOpen] = useState(!compact);
	const [body, setBody] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const drafts = useDraftFiles({text: body, onTextChange: setBody, identifier: issue.identifier});
	const id = useId();

	const send = async () => {
		if (!body.trim() || drafts.uploading) return;
		setError(drafts.trouble);
		if (drafts.trouble) return;
		setBusy(true);
		try {
			await api.createComment(ws.slug, issue.identifier, drafts.finalText(), parentId);
			setBody("");
			if (compact) setOpen(false);
			await onSent();
		} catch (cause) {
			setError(errorText(cause, t("Could not send the comment. Your text is kept, try again.")));
		} finally {
			setBusy(false);
		}
	};

	if (!open) {
		return (
			<Button
				variant={parentId ? "ghost" : "outline"}
				size={parentId ? "sm" : "default"}
				className={parentId ? styles.replyButton : styles.foldedForm}
				onClick={() => setOpen(true)}
			>
				{parentId ? replyLabel : t("Write a comment")}
			</Button>
		);
	}
	return (
		<form
			ref={drafts.zone}
			className={`${styles.commentForm} ${parentId ? styles.reply : ""}`}
			onPaste={drafts.onPaste}
			onSubmit={event => {
				event.preventDefault();
				void send();
			}}
		>
			<label htmlFor={id} className={styles.srOnly}>
				{parentId ? t("Reply in thread") : t("New comment")}
			</label>
			<MentionTextarea
				field={drafts.field}
				id={id}
				className={drafts.dropping ? draft.dropping : undefined}
				value={body}
				rows={compact ? 3 : 4}
				autoFocus={compact}
				placeholder={parentId ? hasAgents ? t("Reply in thread. Markdown works, @ calls an agent.") : t("Reply in thread. Markdown works.") : hasAgents ? t("Comment. Markdown works, @ calls an agent.") : t("Comment. Markdown works.")}
				onValueChange={setBody}
				onKeyDown={event => {
					if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send();
				}}
			/>
			<DraftFiles drafts={drafts} />
			{error ? <FieldError>{error}</FieldError> : null}
			<div className={styles.formActions}>
				<Button type="submit" disabled={busy || drafts.uploading || !body.trim()} aria-busy={busy || undefined}>
					{drafts.uploading ? t("Uploading files") : parentId ? replyLabel : t("Send")}
				</Button>
				{compact ? (
					<Button type="button" variant="outline" onClick={() => setOpen(false)}>
						{t("Cancel")}
					</Button>
				) : null}
			</div>
		</form>
	);
}
