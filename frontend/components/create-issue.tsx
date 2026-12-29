"use client";

import {ChevronDownIcon} from "lucide-react";
import {createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {SelectBox} from "@jourloy/00/cast/select";
import {Switch} from "@jourloy/00/ui/switch";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {ApiError, api, errorText, type Client, type IssueBrief, type IssueKind, type Label, type Priority, type Recurrence, type Status} from "@/lib/api";
import {agentTrouble} from "@/lib/automation";
import {givable, roleKey, teamOf, writerOf} from "@/lib/roles";
import {formatDay, statusesFor, today} from "@/lib/format";
import {draftTitle, issueNames} from "@/lib/issues";
import {rich, t} from "@/lib/language";
import {isMeasured, measureTrouble} from "@/lib/measurements";
import {modelPage} from "@/lib/models";
import {projectChannels} from "@/lib/posts";
import {newSchedule, type RepeatUnit, type Schedule} from "@/lib/recurrences";
import {settingsLike} from "./article-fields";
import {useAutomation} from "./automation";
import {BlockersPicker} from "./blockers-picker";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {AssigneePicker, DueDatePicker, LabelsPicker, PriorityPicker, ProjectPicker, RepeatPicker, StatusPicker} from "./pickers";
import {RequirementsPicker} from "./requirements-picker";
import {RepeatFields} from "./repeat-fields";
import {useTelegram} from "./telegram-channels";
import {RolePicker} from "./role-picker";
import {useRoles} from "./use-roles";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";
import draft from "./draft-files.module.css";

type DraftKind = Exclude<IssueKind, "asset" | "deal">;
const draftKinds: Record<DraftKind, {title: string; placeholder: string; label?: string; /** Asks for the only text: an agent gives these a title. */ empty?: string}> = {
	task: {
		get title() { return t("New issue"); },
		get placeholder() { return t("What needs to be done and how to check it. Markdown works, and you can paste or drop files."); },
	},
	goal: {get title() { return t("New goal"); }, get label() { return t("Expected result"); }, get placeholder() { return t("How will you know the goal is reached?"); }},
	evaluation: {
		get title() { return t("Project evaluation"); },
		get label() { return t("What to evaluate"); },
		get placeholder() { return t("Leave empty to evaluate the whole project, or say what to focus on."); },
	},
	measurement: {
		get title() { return t("Project measurement"); },
		get label() { return t("Notes for the measurement"); },
		get placeholder() { return t("Leave empty for a regular measurement, or say what the scenario should cover."); },
	},
	video: {get title() { return t("New video"); }, get label() { return t("Idea"); }, get placeholder() { return t("What should the video show, and who is it for?"); }},
	model: {get title() { return t("New 3D model"); }, get empty() { return t("Describe the model you need."); }, get placeholder() { return t("Describe the shape, size and style of the model. You can attach references."); }},
	animation: {get title() { return t("New animation"); }, get label() { return t("Model and motion"); }, get empty() { return t("Describe which model to find and how it should move."); }, get placeholder() { return t("Which model in the project should move, and how?"); }},
	reference: {get title() { return t("New reference"); }, get label() { return t("What to draw"); }, get empty() { return t("Describe what to draw."); }, get placeholder() { return t("What to draw and in what style. You can attach images."); }},
	set: {get title() { return t("New asset set"); }, get label() { return t("Idea of the set"); }, get empty() { return t("Describe the idea of the set."); }, get placeholder() { return t("Which assets are in the set, and what do they have in common?"); }},
	article: {
		get title() { return t("New article"); },
		get label() { return t("What to write about and how"); },
		get empty() { return t("Say what the article is about."); },
		get placeholder() { return t("What the article is about, who it is for, and how to write it. Markdown is supported."); },
	},
	post: {get title() { return t("New post"); }, get label() { return t("What to write about"); }, get placeholder() { return t("The topic, who the post is for, which images it needs. Markdown works."); }},
};

/** What can come again on a schedule. */
const repeatableKinds: DraftKind[] = ["task", "measurement"];
/** What can be for a client. */
const clientKinds: DraftKind[] = ["task", "goal"];

export type IssueDraftDefaults = {
	kind?: DraftKind;
	statusId?: string;
	assigneeId?: string | null;
	projectId?: string | null;
	parent?: {id: string; identifier: string} | null;
	/** Whom the issue is for. */
	client?: Client;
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
				<DialogContent closeLabel={t("Close")} className={styles.createDialog}>
					{defaults ? <CreateIssueForm defaults={defaults} onDone={() => setDefaults(null)} /> : null}
				</DialogContent>
			</Dialog>
		</CreateIssueContext.Provider>
	);
}

/** Where a new issue goes unless the person says otherwise. */
export function firstStatus(statuses: Status[]): Status | undefined {
	return statuses.find(status => status.type === "backlog") ?? statuses.find(status => status.type === "unstarted" && !status.agentId) ?? statuses[0];
}

/** A cell of the frame of properties: the name above, the picker fills it whole. */
function Property({title, empty, children}: {title: string; empty?: boolean; children: ReactNode}) {
	return (
		<div className={styles.property} data-empty={empty || undefined}>
			{/* The picker says its name itself. */}
			<span aria-hidden="true" className={styles.propertyTitle}>{title}</span>
			{children}
		</div>
	);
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
	const {client} = defaults;
	/** The deal brings its contact itself. */
	const clientIds = client ? (client.deal ? {dealId: client.deal.id} : {contactId: client.contact?.id}) : null;
	const repeatable = repeatableKinds.includes(kind) && !defaults.parent;
	const schedule = repeatable ? repeat : null;
	// A file belongs to one issue, and a recurring one makes many.
	const drafts = useDraftFiles({text: description, onTextChange: setDescription, identifier: null, enabled: !schedule});
	const evaluate = kind === "evaluation";
	const measure = kind === "measurement";
	/** One agent does it, and its work status is known. */
	const byAgent = evaluate || measure;
	const goal = kind === "goal";
	const staged = kind === "video" || kind === "model" || kind === "animation" || kind === "set" || kind === "reference" || kind === "article";
	const post = kind === "post";
	const [assignee, setAssigneeId] = useState(saved ? saved.assigneeId : defaults.assigneeId);
	const assigneeId = assignee === undefined ? (goal ? ws.viewer.id : null) : assignee;
	const [roleId, setRoleId] = useState(saved?.roleId ?? null);
	const [roles] = useRoles();
	const [chosenAgent, setChosenAgent] = useState((saved?.measure && saved.assigneeId) || "");
	const [settings] = useAutomation(byAgent || kind === "task");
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
	const [more, setMore] = useState(false);

	/** The rarely needed properties of an issue are folded until asked for; those already set stay in sight. */
	const folds = kind === "task" && !schedule;
	const folded = folds && !more;

	const project = ws.projects.find(item => item.id === projectId) ?? null;
	const statuses = statusesFor(ws.statuses, project);
	const status = statuses.find(item => item.id === statusId) ?? firstStatus(statuses);
	const team = teamOf(roles?.roles ?? [], projectId);
	/** Another project may have no such role. */
	const role = givable(team).find(item => roleKey(item) === roleId) ?? null;
	const {setup: telegram, failed: telegramFailed} = useTelegram();
	/** A post goes only to the channels of its project. */
	const channels = project ? projectChannels(telegram, project.id) : [];
	const automation = settings?.automation;
	/** The agent writes the title and the description itself, so one field is enough. A title that came with the draft stays. */
	const writer = kind === "task" && !schedule && !defaults.title ? writerOf(team, automation, projectId, status?.id) : null;
	/** The same goes for a model, an animation, a set and a reference: the first agent that takes it gives it a title. */
	const untitled = Boolean(writer) || (Boolean(draftKinds[kind].empty) && !defaults.title);
	if (untitled && title) {
		setDescription([title, description].filter(part => part.trim()).join("\n\n"));
		setTitle("");
	}
	const agents = (project && automation?.agents.filter(agent => agent.enabled && ws.member(agent.id))) || [];
	const selected = agents.find(agent => agent.id === chosenAgent) ?? agents[0];
	const untyped = measure && project && !isMeasured(project.type);
	const agentReady =
		project && automation?.projects.includes(project.id) && selected && (measure ? !untyped : settings?.criteria);
	const trouble = byAgent && settings && project && selected
		? !automation?.projects.includes(project.id)
			? t("Turn on the project in the agent settings.")
			: (measure ? measureTrouble : agentTrouble)(settings, selected.id, project.id)
		: null;
	const defaultTitle = !byAgent || !project ? "" : measure ? t("Measure project “{name}”", {name: project.name}) : t("Evaluate project “{name}”", {name: project.name});

	const {field} = drafts;
	// The settings may come when a person is already typing the title: they go on in the field that has taken its place.
	useLayoutEffect(() => {
		if (!untitled || document.activeElement !== document.body) return;
		field.current?.focus();
		field.current?.setSelectionRange(field.current.value.length, field.current.value.length);
	}, [untitled, field]);

	const blocked = busy || drafts.uploading || (byAgent && !agentReady) || (staged && !project) || (post && !channels.length);
	/** The next issue keeps the project and the other properties, but not what describes this one. */
	const finish = () => {
		if (!another) return onDone();
		setTitle("");
		setDescription("");
		setBlockedBy([]);
		(untitled ? field : titleField).current?.focus();
	};
	const submit = async (event?: Pick<FormEvent, "preventDefault">) => {
		event?.preventDefault();
		if (blocked) return;
		const name = title.trim() || (untitled ? draftTitle(description) : defaultTitle);
		if (!name) {
			setError(untitled ? (draftKinds[kind].empty ?? t("Describe the issue.")) : t("Enter a title."));
			return;
		}
		if (schedule && !schedule.startsOn) {
			setError(t("Enter the start date."));
			return;
		}
		if (schedule && drafts.files.length) {
			setError(t("Recurring issues cannot have files. Remove them or choose “Does not repeat”."));
			return;
		}
		if (drafts.trouble) {
			setError(drafts.trouble);
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const text = drafts.finalText();
			if (schedule && status) {
				const input = {
					title: name, description: text, statusId: measure ? null : status.id, measure, priority,
					assigneeId: measure ? selected.id : assigneeId, roleId: measure || !role ? null : roleKey(role), labelIds, requires: measure ? [] : requires, projectId, schedule,
					...(saved ? {contactId: saved.contactId, dealId: saved.dealId} : clientIds),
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
					title: made ? t("Issue {identifier} created", {identifier: made.identifier}) : t("Recurring issue saved"),
					description: (
						<>
							{paused ? t("The recurring issue is paused") : t("Next scheduled issue: {day}", {day: formatDay(nextOn)})}
							<br />
							<Link href={`/w/${ws.slug}/recurring`}>{t("All recurring issues")}</Link>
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
				} else if (kind === "article") {
					const {article} = await api.createArticle(ws.slug, {projectId: project.id, topic: text, start: false, ...settingsLike()});
					identifier = article.identifier;
					page = "article";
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
					role: byAgent || goal || !role ? undefined : roleKey(role),
					labelIds,
					projectId,
					parentId: defaults.parent?.id ?? null,
					blockedByIds: goal ? undefined : blockedBy.map(item => item.id),
					requires: goal || measure ? undefined : requires,
					dueDate,
					...clientIds,
				});
				identifier = issue.identifier;
			}
			announceIssuesChanged();
			toast.add({
				title: goal ? t("Goal {identifier} created", {identifier}) : t("Issue {identifier} created", {identifier}),
				description: <Link href={`/w/${ws.slug}/${page}/${identifier}`}>{goal ? t("Open goal") : t("Open issue")}</Link>,
			});
			finish();
		} catch (cause) {
			if (staged && project && cause instanceof ApiError && cause.status === 409) {
				const [section, name] = kind === "video" ? ["videos", t("Videos")] : kind === "reference" ? ["references", t("References")] : ["models", t("3D models")];
				setError(
					<>
						{kind === "reference" ? rich("First choose an agent in <a>“{name}”</a>.", {a: text => <Link href={`/w/${ws.slug}/${section}?project=${project.id}`} target="_blank" rel="noopener noreferrer">{text}</Link>, name}) : rich("First set up the stages in <a>“{name}”</a>.", {a: text => <Link href={`/w/${ws.slug}/${section}?project=${project.id}`} target="_blank" rel="noopener noreferrer">{text}</Link>, name})}
					</>
				);
			} else {
				setError(errorText(cause, t("Could not create the issue. Try again.")));
			}
		} finally {
			setBusy(false);
		}
	};

	return (
		<form onSubmit={submit} onPaste={schedule ? undefined : drafts.onPaste} className={styles.createForm} noValidate>
			<DialogHeader>
				<DialogTitle>{saved ? t("Edit recurring issue") : schedule ? t("New recurring issue") : draftKinds[kind].title}</DialogTitle>
				{saved ? <DialogDescription>{t("Changes apply to upcoming issues. Existing ones stay as they are.")}</DialogDescription> : null}
				{defaults.parent ? <DialogDescription>{t("Sub-issue of {identifier}", {identifier: defaults.parent.identifier})}</DialogDescription> : null}
				{client ? (
					<DialogDescription>
						{client.deal ? t("For the deal {deal}", {deal: `${client.deal.identifier} ${client.deal.title}`}) : t("For {name}", {name: client.contact?.name})}
					</DialogDescription>
				) : null}
				{evaluate ? (
					<DialogDescription>
						{t("The evaluator picks 3 to 8 criteria and starts one agent for each. Scores and explanations appear in the issue. A good result is every score above 8 out of 10.")}
					</DialogDescription>
				) : null}
				{measure ? (
					<DialogDescription>
						{t("The agent measures the metrics set for the project type: FPS and frame time for a game, load speed for a site, startup and memory for an app. Domovoi compares them with the previous measurement.{part}", {part: schedule ? t(" If something got worse, the bot writes to you in Telegram.") : null})}
					</DialogDescription>
				) : null}
				{goal ? <DialogDescription>{t("Add steps after you create the goal. Mark it as reached when you have the result you need.")}</DialogDescription> : null}
				{staged ? <DialogDescription>{t("Save a draft in the project. Open it to start the work.")}</DialogDescription> : null}
				{post ? (
					<DialogDescription>{t("The agent writes the text and attaches images, and you review the post on the issue page.")}</DialogDescription>
				) : null}
			</DialogHeader>
			{saved ? null : (
				<Field>
					<FieldLabel htmlFor={kindId}>{t("Type")}</FieldLabel>
					<SelectBox
						id={kindId}
						value={kind}
						onChange={next => {
							setKind(next);
							setError(null);
						}}
						options={(Object.keys(draftKinds) as DraftKind[])
							.filter(key => !(
								(defaults.parent && key !== "task" && key !== "evaluation") ||
								(client && !clientKinds.includes(key)) ||
								(recurring && !repeatableKinds.includes(key)) ||
								(key === "post" && !channels.length && kind !== "post")
							))
							.map(key => ({value: key, label: issueNames[key]}))}
					/>
				</Field>
			)}
			{untitled ? null : (
				<Field>
					<FieldLabel htmlFor={titleId}>{t("Title")}</FieldLabel>
					<Input
						ref={titleField}
						id={titleId}
						value={title}
						placeholder={goal ? t("Release a demo") : defaultTitle}
						maxLength={255}
						// It comes back when the type changes, and the list of types is still in use then.
						autoFocus={document.activeElement?.id !== kindId}
						aria-invalid={error && !title.trim() && !defaultTitle ? true : undefined}
						onChange={event => setTitle(event.target.value)}
					/>
				</Field>
			)}
			<Field>
				<FieldLabel htmlFor={descriptionId}>{writer ? t("What needs to be done") : (draftKinds[kind].label ?? t("Description"))}</FieldLabel>
				<Textarea
					ref={drafts.field}
					id={descriptionId}
					className={drafts.dropping ? draft.dropping : undefined}
					value={description}
					rows={byAgent || goal ? 3 : 5}
					aria-invalid={error && untitled && !description.trim() ? true : undefined}
					placeholder={writer ? t("Describe the issue in your own words. {agent} will write the title and the description. You can paste or drop files.", {agent: ws.member(writer)?.name}) : schedule && !measure ? t("What needs to be done and how to check it. Markdown works.") : draftKinds[kind].placeholder}
					onChange={event => setDescription(event.target.value)}
					onKeyDown={event => {
						if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit(event);
					}}
				/>
				{schedule && !drafts.files.length ? null : <DraftFiles drafts={drafts} />}
			</Field>
			{staged && !project ? <p className={styles.muted}>{t("Choose a project with its stages set up.")}</p> : null}
			{post && !channels.length ? (
				<p className={styles.muted}>
					{!telegram && !telegramFailed ? (
						t("Loading Telegram channels…")
					) : (
						<>
							{rich("Choose a project with a Telegram channel. Channels are linked to projects in the <a>Telegram settings</a>.", {a: text => <Link href={`/w/${ws.slug}/settings?tab=channels`} onClick={onDone}>{text}</Link>})}
						</>
					)}
				</p>
			) : null}
			{byAgent ? (
				<Field>
					<FieldLabel htmlFor={agentFieldId}>{measure ? t("Who measures") : t("Evaluator")}</FieldLabel>
					{selected ? (
						<SelectBox
							id={agentFieldId}
							value={selected.id}
							onChange={setChosenAgent}
							options={agents.map(agent => ({value: agent.id, label: ws.member(agent.id)?.name ?? t("Agent")}))}
						/>
					) : null}
					{!project ? <p className={styles.muted}>{t("Choose a project in the issue properties.")}</p> : !settings ? (
						<p className={styles.muted}>{t("Loading agent settings…")}</p>
					) : untyped ? (
						<p className={styles.muted}>
							{rich("Set the project type: game, site or app. It decides what to measure. <a>Open project</a>", {a: text => <Link href={`/w/${ws.slug}/projects/${project.id}`} onClick={onDone}>{text}</Link>})}
						</p>
					) : evaluate && !settings.criteria ? <FieldError>{t("Update the Domovoi server to evaluate projects.")}</FieldError> : !selected || trouble ? (
						<p className={styles.muted}>
							{trouble ?? t("Turn on at least one agent.")}{" "}
							<Link href={`/w/${ws.slug}/settings?tab=${project && automation && !automation.projects.includes(project.id) ? "projects" : "team"}`} onClick={onDone}>{t("Agent settings")}</Link>
						</p>
					) : null}
				</Field>
			) : null}
			<div className={styles.properties} role="group" aria-label={t("Issue properties")}>
				<Property title={t("Project")} empty={!project}>
					<ProjectPicker
						projects={ws.projects}
						value={project}
						onChange={id => {
							setProjectId(id);
							if (staged || post) setError(null);
						}}
					/>
				</Property>
				{staged ? null : (
					<>
						{status && !byAgent && !post ? (
							<Property title={t("Status")}>
								<StatusPicker statuses={statuses} value={status} onChange={next => setStatusId(next.id)} />
							</Property>
						) : null}
						{post ? null : (
							<Property title={t("Priority")} empty={!priority}>
								<PriorityPicker value={priority} onChange={setPriority} />
							</Property>
						)}
						{!byAgent ? (
							<Property title={t("Assignee")} empty={!assigneeId}>
								<AssigneePicker
									members={ws.members}
									value={assigneeId ? (ws.member(assigneeId) ?? null) : null}
									onChange={setAssigneeId}
								/>
							</Property>
						) : null}
						{kind === "task" && givable(team).length ? (
							<Property title={t("Role")} empty={!role}>
								<RolePicker
									team={team}
									value={role && {id: roleKey(role), name: role.name, skill: role.skill}}
									onChange={next => {
										setRoleId(next);
										// An agent chosen before would do it instead of the role.
										if (next && assigneeId && ws.member(assigneeId)?.kind === "app") setAssigneeId(null);
									}}
								/>
							</Property>
						) : null}
						{post ? null : (
							<Property title={t("Labels")} empty={!labelIds.length}>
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
								/>
							</Property>
						)}
						{schedule || post ? null : (
							<Property title={t("Due date")} empty={!dueDate}>
								<DueDatePicker value={dueDate} onChange={setDueDate} />
							</Property>
						)}
						{goal || schedule || post || (folded && !blockedBy.length) ? null : (
							<Property title={t("Waits for")} empty={!blockedBy.length}>
								<BlockersPicker value={blockedBy} onChange={setBlockedBy} projectId={projectId} />
							</Property>
						)}
						{goal || post || measure || (folded && !requires.length) ? null : (
							<Property title={t("Computer")} empty={!requires.length}>
								<RequirementsPicker value={requires} onChange={setRequires} />
							</Property>
						)}
						{repeatable && !folded ? (
							<Property title={t("Repeats")} empty={!repeat}>
								<RepeatPicker
									value={repeat?.unit ?? null}
									required={recurring}
									onChange={unit => setRepeat(unit && {
										...newSchedule(unit, today()),
										...(repeat && {every: repeat.every, startsOn: repeat.startsOn, timeZone: repeat.timeZone}),
									})}
								/>
							</Property>
						) : null}
						{folds ? (
							<div className={styles.property}>
								<Button type="button" variant="ghost" size="sm" className={styles.moreProperties} aria-expanded={more} onClick={() => setMore(!more)}>
									{more ? t("Fewer properties") : t("More properties")}
									<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
								</Button>
							</div>
						) : null}
					</>
				)}
			</div>
			{schedule ? <RepeatFields value={schedule} onChange={setRepeat} /> : null}
			{error ? <FieldError>{error}</FieldError> : null}
			<DialogFooter>
				{saved ? null : (
					<div className={styles.createAnother}>
						<Switch id={anotherId} checked={another} onCheckedChange={setAnother} />
						<label htmlFor={anotherId}>{t("Create another")}</label>
					</div>
				)}
				<Button type="button" variant="outline" onClick={onDone}>
					{another ? t("Close") : t("Cancel")}
				</Button>
				<Button type="submit" disabled={blocked} aria-busy={busy || undefined}>
					{drafts.uploading ? t("Uploading files") : saved ? t("Save recurring issue") : schedule ? t("Create recurring issue") : goal ? t("Create goal") : staged ? t("Save draft") : post ? t("Create post") : t("Create issue")}
				</Button>
			</DialogFooter>
		</form>
	);
}
