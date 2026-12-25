"use client";

import Link from "next/link";
import {createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Switch} from "@jourloy/00/ui/switch";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {ApiError, api, errorText, type IssueBrief, type IssueKind, type Label, type Priority, type Recurrence, type Status} from "@/lib/api";
import {agentTrouble, workStatusOf} from "@/lib/automation";
import {formatDay, today} from "@/lib/format";
import {issueNames} from "@/lib/issues";
import {isMeasured, measureTrouble} from "@/lib/measurements";
import {modelPage} from "@/lib/models";
import {projectChannels} from "@/lib/posts";
import {newSchedule, type RepeatUnit, type Schedule} from "@/lib/recurrences";
import {useAutomation} from "./automation";
import {BlockersPicker} from "./blockers-picker";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {AssigneePicker, DueDatePicker, LabelsPicker, PriorityPicker, ProjectPicker, RepeatPicker, StatusPicker} from "./pickers";
import {RequirementsPicker} from "./requirements-picker";
import {RepeatFields} from "./repeat-fields";
import {useTelegram} from "./telegram-channels";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";
import draft from "./draft-files.module.css";

type DraftKind = Exclude<IssueKind, "asset">;
const draftKinds: Record<DraftKind, {title: string; placeholder: string; label?: string}> = {
	task: {
		title: "New issue",
		placeholder: "What needs to be done and how to check it. Markdown works, and you can paste or drop files.",
	},
	goal: {title: "New goal", label: "Expected result", placeholder: "How will you know the goal is reached?"},
	evaluation: {
		title: "Project evaluation",
		label: "What to evaluate",
		placeholder: "Leave empty to evaluate the whole project, or say what to focus on.",
	},
	measurement: {
		title: "Project measurement",
		label: "Notes for the measurement",
		placeholder: "Leave empty for a regular measurement, or say what the scenario should cover.",
	},
	video: {title: "New video", label: "Idea", placeholder: "What should the video show, and who is it for?"},
	model: {title: "New 3D model", placeholder: "Describe the shape, size and style of the model. You can attach references."},
	animation: {title: "New animation", placeholder: "Which model in the project should move, and how?"},
	reference: {title: "New reference", placeholder: "What to draw and in what style. You can attach images."},
	set: {title: "New asset set", placeholder: "Which assets are in the set, and what do they have in common?"},
	post: {title: "New post", label: "What to write about", placeholder: "The topic, who the post is for, which images it needs. Markdown works."},
};

/** What can come again on a schedule. */
const repeatableKinds: DraftKind[] = ["task", "measurement"];

export type IssueDraftDefaults = {
	kind?: DraftKind;
	statusId?: string;
	assigneeId?: string | null;
	projectId?: string | null;
	parent?: {id: string; identifier: string} | null;
	/** The issue comes again on a schedule. */
	repeat?: RepeatUnit;
	title?: string;
	description?: string;
	/** Changes this recurring issue instead of creating one. */
	recurrence?: Recurrence;
};

const ISSUES_CHANGED = "domovoi:issues-changed";
const deleting = new Set<string>();

export async function deleteIssue(slug: string, identifier: string) {
	// A server event can arrive before the DELETE response reaches the browser.
	deleting.add(identifier);
	try {
		await api.deleteIssue(slug, identifier);
		announceIssuesChanged({deleted: identifier});
	} finally {
		deleting.delete(identifier);
	}
}

/** Deletes the issues in one request; those it could not delete are returned. */
export async function deleteIssues(slug: string, identifiers: string[]) {
	for (const identifier of identifiers) deleting.add(identifier);
	try {
		const {failed} = await api.batchIssues(slug, {delete: identifiers});
		const kept = new Set(failed.map(failure => failure.identifier));
		for (const identifier of identifiers) if (!kept.has(identifier)) announceIssuesChanged({deleted: identifier});
		return failed;
	} finally {
		for (const identifier of identifiers) deleting.delete(identifier);
	}
}

/** Tells every open list that issues changed, so they read them again. */
export function announceIssuesChanged(change?: {deleted: string}) {
	window.dispatchEvent(new CustomEvent(ISSUES_CHANGED, {detail: change}));
}

export function useIssuesChanged(listener: () => void, identifier?: string) {
	useEffect(() => {
		const onChange = (event: Event) => {
			// A deleted detail view can stay mounted until navigation finishes.
			if (identifier && (event as CustomEvent).detail?.deleted === identifier) {
				window.removeEventListener(ISSUES_CHANGED, onChange);
				return;
			}
			if (!identifier || !deleting.has(identifier)) listener();
		};
		window.addEventListener(ISSUES_CHANGED, onChange);
		return () => window.removeEventListener(ISSUES_CHANGED, onChange);
	}, [listener, identifier]);
}

const CreateIssueContext = createContext<(defaults?: IssueDraftDefaults) => void>(() => {});

export function useCreateIssue() {
	return useContext(CreateIssueContext);
}

function isTyping(target: EventTarget | null): boolean {
	const element = target as HTMLElement | null;
	return Boolean(element?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']"));
}

/** The "new issue" dialog for the whole workspace: the button in the bar, the C key, and lists. */
export function CreateIssueProvider({children}: {children: ReactNode}) {
	const [defaults, setDefaults] = useState<IssueDraftDefaults | null>(null);
	const open = useCallback((value: IssueDraftDefaults = {}) => setDefaults(value), []);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key.toLowerCase() !== "c" || event.metaKey || event.ctrlKey || event.altKey) return;
			if (isTyping(event.target)) return;
			event.preventDefault();
			setDefaults(current => current ?? {});
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	return (
		<CreateIssueContext.Provider value={open}>
			{children}
			<Dialog open={defaults !== null} onOpenChange={next => (next ? null : setDefaults(null))}>
				<DialogContent closeLabel="Close" className={styles.createDialog}>
					{defaults ? <CreateIssueForm defaults={defaults} onDone={() => setDefaults(null)} /> : null}
				</DialogContent>
			</Dialog>
		</CreateIssueContext.Provider>
	);
}

/** Where a new issue goes unless the person says otherwise. */
export function firstStatus(statuses: Status[]): Status | undefined {
	return statuses.find(status => status.type === "backlog") ?? statuses.find(status => status.type === "unstarted") ?? statuses[0];
}

function CreateIssueForm({defaults, onDone}: {defaults: IssueDraftDefaults; onDone: () => void}) {
	const ws = useWorkspace();
	const saved = defaults.recurrence;
	/** Opened from the list of recurring issues: it stays one. */
	const recurring = Boolean(saved || defaults.repeat);
	const kindId = useId();
	const titleId = useId();
	const descriptionId = useId();
	const agentFieldId = useId();
	const anotherId = useId();
	const titleField = useRef<HTMLInputElement>(null);
	const [statusId, setStatusId] = useState<string | undefined>((saved ? saved.statusId : defaults.statusId) ?? undefined);
	const [title, setTitle] = useState(saved?.title ?? defaults.title ?? "");
	const [description, setDescription] = useState(saved?.description ?? defaults.description ?? "");
	const [priority, setPriority] = useState<Priority>(saved?.priority ?? 0);
	const [kind, setKind] = useState<DraftKind>(saved?.measure ? "measurement" : (defaults.kind ?? "task"));
	const [repeat, setRepeat] = useState<Schedule | null>(
		saved?.schedule ?? (defaults.repeat ? newSchedule(defaults.repeat, today()) : null)
	);
	const repeatable = repeatableKinds.includes(kind) && !defaults.parent;
	const schedule = repeatable ? repeat : null;
	// A file belongs to one issue, and a recurring one makes many.
	const drafts = useDraftFiles({text: description, onTextChange: setDescription, identifier: null, enabled: !schedule});
	const evaluate = kind === "evaluation";
	const measure = kind === "measurement";
	/** One agent does it, and its work status is known. */
	const byAgent = evaluate || measure;
	const goal = kind === "goal";
	const staged = kind === "video" || kind === "model" || kind === "animation" || kind === "set" || kind === "reference";
	const post = kind === "post";
	const [assignee, setAssigneeId] = useState(saved ? saved.assigneeId : defaults.assigneeId);
	const assigneeId = assignee === undefined ? (goal ? ws.viewer.id : null) : assignee;
	const [chosenAgent, setChosenAgent] = useState((saved?.measure && saved.assigneeId) || "");
	const [settings] = useAutomation(byAgent);
	const [labelIds, setLabelIds] = useState<string[]>(saved?.labelIds ?? []);
	// The bar button and the C key name no project: on a project page the issue goes to that project.
	const [projectId, setProjectId] = useState<string | null>(
		saved ? saved.projectId : defaults.projectId === undefined ? (ws.pageProject?.id ?? null) : defaults.projectId
	);
	const [dueDate, setDueDate] = useState<string | null>(null);
	const [blockedBy, setBlockedBy] = useState<IssueBrief[]>([]);
	const [requires, setRequires] = useState<string[]>(saved?.requires ?? []);
	const [labels, setLabels] = useState<Label[]>(ws.labels);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<ReactNode>(null);
	/** The dialog stays open for the next issue. */
	const [another, setAnother] = useState(false);

	const statuses = ws.statuses;
	const status = statuses.find(item => item.id === statusId) ?? firstStatus(statuses);
	const project = ws.projects.find(item => item.id === projectId) ?? null;
	const {setup: telegram, failed: telegramFailed} = useTelegram();
	/** A post goes only to the channels of its project. */
	const channels = project ? projectChannels(telegram, project.id) : [];
	const automation = settings?.automation;
	const agents = automation?.agents.filter(agent => {
		const from = project ? workStatusOf(automation, project.id, agent.id) : null;
		const status = from ? ws.status(from) : null;
		return agent.enabled && ws.member(agent.id) && status && status.type !== "completed" && status.type !== "canceled";
	}) ?? [];
	const selected = agents.find(agent => agent.id === chosenAgent) ?? agents[0];
	const untyped = measure && project && !isMeasured(project.type);
	const agentReady =
		project && automation?.projects.includes(project.id) && selected && (measure ? !untyped : settings?.criteria);
	const trouble = byAgent && settings && project && selected
		? !automation?.projects.includes(project.id)
			? "Turn on the project in the agent settings."
			: (measure ? measureTrouble : agentTrouble)(settings, selected.id, project.id)
		: null;
	const defaultTitle = !byAgent || !project ? "" : `${measure ? "Measure" : "Evaluate"} project “${project.name}”`;

	const blocked = busy || drafts.uploading || (byAgent && !agentReady) || (staged && !project) || (post && !channels.length);
	/** The next issue keeps the project and the other properties, but not what describes this one. */
	const finish = () => {
		if (!another) return onDone();
		setTitle("");
		setDescription("");
		setBlockedBy([]);
		titleField.current?.focus();
	};
	const submit = async (event?: Pick<FormEvent, "preventDefault">) => {
		event?.preventDefault();
		if (blocked) return;
		if (!title.trim() && !defaultTitle) {
			setError("Enter a title.");
			return;
		}
		if (schedule && !schedule.startsOn) {
			setError("Enter the start date.");
			return;
		}
		if (schedule && drafts.files.length) {
			setError("Recurring issues cannot have files. Remove them or choose “Does not repeat”.");
			return;
		}
		if (drafts.trouble) {
			setError(drafts.trouble);
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const name = title.trim() || defaultTitle;
			const text = drafts.finalText();
			if (schedule && status) {
				const input = {
					title: name, description: text, statusId: measure ? null : status.id, measure, priority,
					assigneeId: measure ? selected.id : assigneeId, labelIds, requires: measure ? [] : requires, projectId, schedule,
					paused: saved?.paused ?? false,
				};
				const {recurrence} = saved
					? await api.saveRecurrence(ws.slug, saved.id, input)
					: await api.createRecurrence(ws.slug, input);
				const {issue, nextOn, paused} = recurrence;
				// The first day, or a changed one, can be today: then the issue is there already.
				const made = issue && issue.id !== saved?.issue?.id ? issue : null;
				announceIssuesChanged();
				toast.add({
					title: made ? `Issue ${made.identifier} created` : "Recurring issue saved",
					description: (
						<>
							{paused ? "The recurring issue is paused" : `Next scheduled issue: ${formatDay(nextOn)}`}
							<br />
							<Link href={`/w/${ws.slug}/recurring`}>All recurring issues</Link>
						</>
					),
				});
				finish();
				return;
			}
			let identifier: string;
			let page = "issue";
			if (post && project) {
				const made = await api.createPost(ws.slug, {
					title: name,
					description: text,
					projectId: project.id,
					assigneeId,
					channelIds: channels.filter(channel => channel.state === "ok").map(channel => channel.id),
				});
				identifier = made.identifier;
			} else if (staged && project) {
				const input = {projectId: project.id, title: name};
				if (kind === "video") {
					const {video} = await api.createVideo(ws.slug, {...input, idea: text});
					identifier = video.identifier;
					page = "video";
				} else {
					const {model} = await api.createModel(ws.slug, {...input, description: text, isAnimation: kind === "animation", isSet: kind === "set", isReference: kind === "reference"});
					identifier = model.identifier;
					page = modelPage(model);
				}
			} else {
				const {issue} = await api.createIssue(ws.slug, {
					title: name,
					description: text,
					goal: goal || undefined,
					evaluateProject: evaluate || undefined,
					measure: measure || undefined,
					statusId: byAgent ? undefined : status?.id,
					priority,
					assigneeId: byAgent ? selected.id : assigneeId,
					labelIds,
					projectId,
					parentId: defaults.parent?.id ?? null,
					blockedByIds: goal ? undefined : blockedBy.map(item => item.id),
					requires: goal || measure ? undefined : requires,
					dueDate,
				});
				identifier = issue.identifier;
			}
			announceIssuesChanged();
			toast.add({
				title: `${goal ? "Goal" : "Issue"} ${identifier} created`,
				description: <Link href={`/w/${ws.slug}/${page}/${identifier}`}>{goal ? "Open goal" : "Open issue"}</Link>,
			});
			finish();
		} catch (cause) {
			if (staged && project && cause instanceof ApiError && cause.status === 409) {
				const [section, name] = kind === "video" ? ["videos", "Videos"] : kind === "reference" ? ["references", "References"] : ["models", "3D models"];
				setError(
					<>
						First {kind === "reference" ? "choose an agent" : "set up the stages"} in{" "}
						<Link href={`/w/${ws.slug}/${section}?project=${project.id}`} target="_blank" rel="noopener noreferrer">
							“{name}”
						</Link>.
					</>
				);
			} else {
				setError(errorText(cause, "Could not create the issue. Try again."));
			}
		} finally {
			setBusy(false);
		}
	};

	return (
		<form onSubmit={submit} onPaste={schedule ? undefined : drafts.onPaste} className={styles.createForm} noValidate>
			<DialogHeader>
				<DialogTitle>{saved ? "Edit recurring issue" : schedule ? "New recurring issue" : draftKinds[kind].title}</DialogTitle>
				{saved ? <DialogDescription>Changes apply to upcoming issues. Existing ones stay as they are.</DialogDescription> : null}
				{defaults.parent ? <DialogDescription>Sub-issue of {defaults.parent.identifier}</DialogDescription> : null}
				{evaluate ? (
					<DialogDescription>
						The evaluator picks 3 to 8 criteria and starts one agent for each. Scores and explanations appear in the issue.
						A good result is every score above 8 out of 10.
					</DialogDescription>
				) : null}
				{measure ? (
					<DialogDescription>
						The agent measures the metrics set for the project type: FPS and frame time for a game, load speed for a site,
						startup and memory for an app. Domovoi compares them with the previous measurement.
						{schedule ? " If something got worse, the bot writes to you in Telegram." : null}
					</DialogDescription>
				) : null}
				{goal ? <DialogDescription>Add steps after you create the goal. Mark it as reached when you have the result you need.</DialogDescription> : null}
				{staged ? <DialogDescription>Save a draft in the project. Open it to start the work.</DialogDescription> : null}
				{post ? (
					<DialogDescription>The agent writes the text and attaches images, and you review the post on the issue page.</DialogDescription>
				) : null}
			</DialogHeader>
			{saved ? null : (
				<Field>
					<FieldLabel htmlFor={kindId}>Type</FieldLabel>
					<NativeSelect id={kindId} value={kind} onChange={event => {
						setKind(event.target.value as DraftKind);
						setError(null);
					}}>
						{(Object.keys(draftKinds) as DraftKind[]).map(key =>
							(defaults.parent && key !== "task" && key !== "evaluation") ||
							(recurring && !repeatableKinds.includes(key)) ||
							(key === "post" && !channels.length && kind !== "post") ? null : (
								<NativeSelectOption key={key} value={key}>{issueNames[key]}</NativeSelectOption>
							)
						)}
					</NativeSelect>
				</Field>
			)}
			<Field>
				<FieldLabel htmlFor={titleId}>Title</FieldLabel>
				<Input
					ref={titleField}
					id={titleId}
					value={title}
					placeholder={goal ? "Release a demo" : defaultTitle}
					maxLength={255}
					autoFocus
					aria-invalid={error && !title.trim() && !defaultTitle ? true : undefined}
					onChange={event => setTitle(event.target.value)}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={descriptionId}>{draftKinds[kind].label ?? "Description"}</FieldLabel>
				<Textarea
					ref={drafts.field}
					id={descriptionId}
					className={drafts.dropping ? draft.dropping : undefined}
					value={description}
					rows={byAgent || goal ? 3 : 5}
					placeholder={schedule && !measure ? "What needs to be done and how to check it. Markdown works." : draftKinds[kind].placeholder}
					onChange={event => setDescription(event.target.value)}
					onKeyDown={event => {
						if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit(event);
					}}
				/>
				{schedule && !drafts.files.length ? null : <DraftFiles drafts={drafts} />}
			</Field>
			{staged && !project ? <p className={styles.muted}>Choose a project with its stages set up.</p> : null}
			{post && !channels.length ? (
				<p className={styles.muted}>
					{!telegram && !telegramFailed ? (
						"Loading Telegram channels…"
					) : (
						<>
							Choose a project with a Telegram channel. Channels are linked to projects in the{" "}
							<Link href={`/w/${ws.slug}/settings?tab=telegram`} onClick={onDone}>
								Telegram settings
							</Link>
							.
						</>
					)}
				</p>
			) : null}
			{byAgent ? (
				<Field>
					<FieldLabel htmlFor={agentFieldId}>{measure ? "Who measures" : "Evaluator"}</FieldLabel>
					{selected ? (
						<NativeSelect id={agentFieldId} value={selected.id} onChange={event => setChosenAgent(event.target.value)}>
							{agents.map(agent => (
								<NativeSelectOption key={agent.id} value={agent.id}>{ws.member(agent.id)?.name}</NativeSelectOption>
							))}
						</NativeSelect>
					) : null}
					{!project ? <p className={styles.muted}>Choose a project in the issue properties.</p> : !settings ? (
						<p className={styles.muted}>Loading agent settings…</p>
					) : untyped ? (
						<p className={styles.muted}>
							Set the project type: game, site or app. It decides what to measure.{" "}
							<Link href={`/w/${ws.slug}/projects/${project.id}`} onClick={onDone}>Open project</Link>
						</p>
					) : evaluate && !settings.criteria ? <FieldError>Update the Domovoi server to evaluate projects.</FieldError> : !selected || trouble ? (
						<p className={styles.muted}>
							{trouble ?? "Turn on at least one agent."}{" "}
							<Link href={`/w/${ws.slug}/settings?tab=agents`} onClick={onDone}>Agent settings</Link>
						</p>
					) : null}
				</Field>
			) : null}
			<div className={styles.chips} role="group" aria-label="Issue properties">
				{staged ? null : (
					<>
						{status && !byAgent && !post ? (
							<StatusPicker statuses={statuses} value={status} onChange={next => setStatusId(next.id)} layout="chip" />
						) : null}
						{post ? null : <PriorityPicker value={priority} onChange={setPriority} layout="chip" />}
						{!byAgent ? (
							<AssigneePicker
								members={ws.members}
								value={assigneeId ? (ws.member(assigneeId) ?? null) : null}
								onChange={setAssigneeId}
								layout="chip"
							/>
						) : null}
						{post ? null : (
							<LabelsPicker
								labels={labels}
								value={labels.filter(label => labelIds.includes(label.id))}
								onChange={setLabelIds}
								onCreate={async name => {
									const {label} = await api.createLabel(ws.slug, {name});
									setLabels(current => [...current, label]);
									void ws.reload();
									return label;
								}}
								layout="chip"
							/>
						)}
						{goal || schedule || post ? null : <BlockersPicker value={blockedBy} onChange={setBlockedBy} projectId={projectId} layout="chip" />}
						{goal || post || measure ? null : <RequirementsPicker value={requires} onChange={setRequires} layout="chip" />}
						{schedule || post ? null : <DueDatePicker value={dueDate} onChange={setDueDate} layout="chip" />}
						{repeatable ? (
							<RepeatPicker
								value={repeat?.unit ?? null}
								required={recurring}
								onChange={unit => setRepeat(unit && {
									...newSchedule(unit, today()),
									...(repeat && {every: repeat.every, startsOn: repeat.startsOn, timeZone: repeat.timeZone}),
								})}
							/>
						) : null}
					</>
				)}
				<ProjectPicker
					projects={ws.projects}
					value={project}
					onChange={id => {
						setProjectId(id);
						if (staged || post) setError(null);
					}}
					layout="chip"
				/>
			</div>
			{schedule ? <RepeatFields value={schedule} onChange={setRepeat} /> : null}
			{error ? <FieldError>{error}</FieldError> : null}
			<DialogFooter>
				{saved ? null : (
					<div className={styles.createAnother}>
						<Switch id={anotherId} checked={another} onCheckedChange={setAnother} />
						<label htmlFor={anotherId}>Create another</label>
					</div>
				)}
				<Button type="button" variant="outline" onClick={onDone}>
					{another ? "Close" : "Cancel"}
				</Button>
				<Button type="submit" disabled={blocked} aria-busy={busy || undefined}>
					{drafts.uploading ? "Uploading files" : saved ? "Save recurring issue" : schedule ? "Create recurring issue" : goal ? "Create goal" : staged ? "Save draft" : post ? "Create post" : "Create issue"}
				</Button>
			</DialogFooter>
		</form>
	);
}
