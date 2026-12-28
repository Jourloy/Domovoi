"use client";

import {CalendarIcon, EllipsisIcon, ExternalLinkIcon, PencilIcon, PlusIcon, Trash2Icon} from "lucide-react";
import {useCallback, useEffect, useId, useMemo, useState, type ComponentProps, type FormEvent, type ReactNode} from "react";
import {Badge, type BadgeProps} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/cast/button";
import {sheet} from "@jourloy/00/cast/figures";
import {RadioGroup, RadioGroupItem} from "@jourloy/00/ui/radio-group";
import {DatePickerInput, parsePickerDate, toIsoDate} from "@jourloy/00/ui/date-picker";
import {Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger} from "@jourloy/00/cast/dialog";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLinkItem, DropdownMenuTrigger} from "@jourloy/00/cast/dropdown-menu";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/cast/select";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {
	api,
	errorText,
	type GamePlatform,
	type Project,
	type ProjectInput,
	type ProjectState,
	type ProjectType,
} from "@/lib/api";
import {
	formatDay,
	gamePlatformNames,
	gamePlatformOrder,
	projectStateNames,
	projectStateOrder,
	projectTypeNames,
	projectTypeOrder,
} from "@/lib/format";
import {brief} from "@/lib/brief";
import {buildStageNames} from "@/lib/builds";
import type {ProjectDraft} from "@/lib/analyses";
import {defaultProjectLook, type LabelLook} from "@/lib/labels";
import {t} from "@/lib/language";
import {isMeasured} from "@/lib/measurements";
import {showProjectSections} from "@/lib/routes";
import {engineNames, frameworkNames, languageNames, type Framework, type GameEngine, type Language} from "@/lib/stack";
import {PauseButton, PauseList} from "./agent-pauses";
import {ProjectRulesDialog} from "./agent-rules";
import {useAutomation} from "./automation";
import {BugIntakeDialog} from "./bug-intake";
import {RequestFormDialog} from "./request-form";
import {ProjectBuild} from "./project-build";
import {Confirm} from "./confirm";
import {useCreateIssue, useIssuesChanged} from "./create-issue";
import {UserAvatar} from "./icons";
import {IntegrationDialog} from "./integration";
import {IssuesView} from "./issues-view";
import {LabelLookPicker, LabelMark} from "./label";
import {Markdown} from "./markdown";
import {PageHeader} from "./page-header";
import {ProjectStats} from "./project-stats";
import {ProjectAssessments} from "./assessments";
import {ProjectVideos} from "./video-workflow";
import {usePageProject, useWorkspace} from "./workspace";
import {parseTypedDate} from "./pickers";
import styles from "./app.module.css";
import own from "./projects.module.css";

/**
 * Agents and teammates change projects on other screens too,
 * so the list is read again on opening and after every change.
 */
function useFreshProjects() {
	const {reload} = useWorkspace();
	const refresh = useCallback(() => {
		// A failed refresh keeps the previous list; the next one tries again.
		reload().catch(() => {});
	}, [reload]);
	useEffect(refresh, [refresh]);
	useIssuesChanged(refresh);
}

const options = <T extends string>(names: Record<T, string>, order = Object.keys(names) as T[]) =>
	order.map(value => ({value, get label(): ReactNode { return names[value]; }}));

const stateOptions = options(projectStateNames, projectStateOrder);
const typeOptions = [{value: null, get label() { return t("Not set"); }}, ...options(projectTypeNames, projectTypeOrder)];
const platformOptions = options(gamePlatformNames, gamePlatformOrder);
const engineOptions = [{value: null, get label() { return t("Not set"); }}, ...options(engineNames)];
const frameworkOptions = [{value: null, get label() { return t("Not set"); }}, ...options(frameworkNames)];
const languageOptions = options(languageNames);

/** A property of the project to choose from a list; with `multiple`, several values of it. */
function SelectField<Value, Multiple extends boolean | undefined = false>({
	label,
	items,
	className,
	...props
}: Omit<ComponentProps<typeof Select<Value, Multiple>>, "items" | "children"> & {
	label: string;
	items: {value: Value; label: ReactNode}[];
	className?: string;
}) {
	const id = useId();
	return (
		<Field className={className}>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Select<Value, Multiple> items={items} {...props}>
				<SelectTrigger id={id}>
					<SelectValue placeholder={t("Not set")} />
				</SelectTrigger>
				<SelectContent alignItemWithTrigger={false} className={own.options}>
					{items.map(item => (
						<SelectItem key={String(item.value)} value={item.value}>
							{item.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</Field>
	);
}

export function ProjectDialog({
	open,
	project,
	initial,
	onClose,
	onSaved,
}: {
	open: boolean;
	project?: Project;
	initial?: ProjectDraft;
	onClose: () => void;
	onSaved: (project: Project) => void;
}) {
	const ws = useWorkspace();
	const formId = useId();
	const nameId = useId();
	const descriptionId = useId();
	const dateId = useId();
	const repositoryId = useId();
	const [name, setName] = useState(project?.name ?? initial?.name ?? "");
	const [description, setDescription] = useState(project?.description ?? initial?.description ?? "");
	const [look, setLook] = useState<LabelLook>(
		project ? {color: project.color, icon: project.icon} : defaultProjectLook
	);
	const [state, setState] = useState<ProjectState>(project?.state ?? "planned");
	const [type, setType] = useState<ProjectType | null>(project?.type ?? initial?.type ?? null);
	const [platforms, setPlatforms] = useState<GamePlatform[]>(project?.platforms ?? initial?.platforms ?? []);
	const [engine, setEngine] = useState<GameEngine | null>(project?.engine ?? null);
	const [framework, setFramework] = useState<Framework | null>(project?.framework ?? null);
	const [languages, setLanguages] = useState<Language[]>(project?.languages ?? []);
	const [repository, setRepository] = useState(project?.repository ?? "");
	const [leadId, setLeadId] = useState<string | null>(project?.lead?.id ?? null);
	const [targetDate, setTargetDate] = useState<string | null>(project?.targetDate ?? null);
	const [wrongDate, setWrongDate] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const router = useRouter();

	const game = type === "game";
	const software = type === "app" || type === "site";
	const leads = [
		{value: null, label: t("Not set")},
		...ws.members
			.filter(member => member.kind === "human")
			.map(member => ({
				value: member.id,
				label: (
					<span className={own.leadOption}>
						<UserAvatar user={member} size="sm" />
						<span className={own.badgeText}>{member.name || t("No name")}</span>
					</span>
				),
			})),
	];

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!name.trim()) {
			setError(t("Enter the project name."));
			return;
		}
		if (wrongDate) {
			setError(t("Enter the target date as YYYY-MM-DD or leave it empty."));
			return;
		}
		setBusy(true);
		setError(null);
		const input: ProjectInput = {
			name: name.trim(),
			description,
			...look,
			state,
			type,
			platforms: game ? platforms : [],
			engine: game ? engine : null,
			framework: software ? framework : null,
			languages,
			repository: repository.trim() || null,
			leadId,
			targetDate,
		};
		try {
			const result = project
				? await api.updateProject(ws.slug, project.id, input)
				: await api.createProject(ws.slug, input);
			await ws.reload();
			onSaved(result.project);
		} catch (cause) {
			setError(errorText(cause, t("Could not save the project. Try again.")));
		} finally {
			setBusy(false);
		}
	};

	const remove = async (project: Project) => {
		try {
			await api.deleteProject(ws.slug, project.id);
			await ws.reload();
			router.replace(`/w/${ws.slug}/projects`);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not delete the project.")), type: "error"});
		}
	};

	return (
		<Dialog open={open} onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={styles.createDialog}>
				<DialogHeader>
					<DialogTitle>{project ? t("Edit project") : t("New project")}</DialogTitle>
				</DialogHeader>
				<form id={formId} className={styles.createForm} onSubmit={submit} noValidate>
					{!project && !initial ? (
						<RadioGroup
							className={own.choices}
							aria-label={t("How to create the project")}
							value="plain"
							onValueChange={value => {
								if (value === "agents") router.push(`/w/${ws.slug}/projects/new`);
							}}
						>
							<label>
								<RadioGroupItem value="plain" />
								{t("Regular project")}
							</label>
							<label>
								<RadioGroupItem value="agents" />
								{t("With agents")}
							</label>
						</RadioGroup>
					) : null}
					<div className={own.nameRow}>
						<LabelLookPicker
							label={t("Project color and icon")}
							value={look}
							onChange={change => setLook(current => ({...current, ...change}))}
						/>
						<Field>
							<FieldLabel htmlFor={nameId}>{t("Name##of a thing")}</FieldLabel>
							<Input
								id={nameId}
								value={name}
								maxLength={80}
								autoFocus
								onChange={event => setName(event.target.value)}
							/>
						</Field>
					</div>
					<Field>
						<FieldLabel htmlFor={descriptionId}>{t("Description")}</FieldLabel>
						<Textarea
							id={descriptionId}
							className={initial ? own.reportBrief : undefined}
							value={description}
							rows={5}
							maxLength={10000}
							placeholder={t("The goal of the project and what it includes. Markdown is supported.")}
							onChange={event => setDescription(event.target.value)}
						/>
					</Field>
					<div className={own.properties} role="group" aria-label={t("Project properties")}>
						<SelectField label={t("State")} items={stateOptions} value={state} onValueChange={next => next && setState(next)} />
						<SelectField label={t("Lead")} items={leads} value={leadId} onValueChange={setLeadId} />
						<Field>
							<FieldLabel htmlFor={dateId}>{t("Target date")}</FieldLabel>
							<DatePickerInput
								formatDate={toIsoDate}
								parseDate={parseTypedDate}
								placeholder={t("YYYY-MM-DD")}
								buttonLabel={t("Choose a date")}
								popupLabel={t("Choose a date")}
								id={dateId}
								className={own.date}
								value={targetDate ? parsePickerDate(targetDate) : undefined}
								onValueChange={day => {
									setWrongDate(false);
									setTargetDate(day ? toIsoDate(day) : null);
								}}
								onInvalidText={() => setWrongDate(true)}
							/>
						</Field>
						<SelectField label={t("Type")} items={typeOptions} value={type} onValueChange={setType} />
						{game ? <SelectField label={t("Engine")} items={engineOptions} value={engine} onValueChange={setEngine} /> : null}
						{software ? (
							<SelectField label={t("Framework")} items={frameworkOptions} value={framework} onValueChange={setFramework} />
						) : null}
						<SelectField
							multiple
							label={t("Languages")}
							className={type ? undefined : own.wide}
							items={languageOptions}
							value={languages}
							onValueChange={setLanguages}
						/>
						{game ? (
							<SelectField multiple label={t("Platforms")} items={platformOptions} value={platforms} onValueChange={setPlatforms} />
						) : null}
						<Field className={game ? own.wide : own.full}>
							<FieldLabel htmlFor={repositoryId}>{t("Repository")}</FieldLabel>
							<Input
								id={repositoryId}
								type="url"
								value={repository}
								maxLength={1000}
								placeholder="https://"
								onChange={event => setRepository(event.target.value)}
							/>
						</Field>
					</div>
				</form>
				{error ? <FieldError>{error}</FieldError> : null}
				<DialogFooter>
					{project ? (
						<Confirm
							trigger={
								<Button type="button" variant="ghost" className={own.remove}>
									<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
									{t("Delete")}
								</Button>
							}
							title={t("Delete the project “{name}”?", {name: project.name})}
							description={t("All issues, videos and 3D models of the project, their discussions and files, and its conversations and recurring issues will be deleted forever with it. Contacts and analysis reports will stay in the workspace.")}
							action={t("Delete project")}
							onConfirm={() => void remove(project)}
						/>
					) : null}
					<Button type="button" variant="outline" onClick={onClose}>
						{t("Cancel")}
					</Button>
					<Button
						type="submit"
						form={formId}
						disabled={busy}
						aria-busy={busy || undefined}
					>
						{project ? t("Save") : t("Create project")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

export function ProjectsPage() {
	const ws = useWorkspace();
	useFreshProjects();
	const router = useRouter();
	const [creating, setCreating] = useState(false);

	return (
		<>
			<PageHeader
				title={t("Projects")}
				description={t("A project groups issues around one goal.")}
				actions={
					<Button onClick={() => setCreating(true)}>
						<PlusIcon aria-hidden="true" strokeWidth={1.5} />
						{t("New project")}
					</Button>
				}
			/>
			{ws.projects.length === 0 ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{t("No projects yet")}</EmptyTitle>
						<EmptyDescription>{t("Create a project to follow a group of issues and its target date.")}</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button onClick={() => setCreating(true)}>{t("Create project")}</Button>
					</EmptyContent>
				</Empty>
			) : (
				<ul {...sheet} className={styles.rows}>
					{ws.projects.map(project => (
						<li key={project.id} className={`${styles.rowItem} ${own.projectRow}`}>
							<Link href={`/w/${ws.slug}/projects/${project.id}`} className={own.projectName}>
								<LabelMark color={project.color} icon={project.icon} />
								{project.name}
							</Link>
							<Badge variant={stateTones[project.state]} className={own.state}>
								{project.build && project.build.stage !== "done" && project.state === "started"
									? buildStageNames[project.build.stage]
									: projectStateNames[project.state]}
							</Badge>
							<span className={own.lead}>
								<UserAvatar user={project.lead} size="sm" />
								{project.lead?.name ?? t("No lead")}
							</span>
							<span className={own.target}>{project.targetDate ? t("by {day}", {day: formatDay(project.targetDate)}) : t("No target date")}</span>
						</li>
					))}
				</ul>
			)}
			{creating ? (
				<ProjectDialog
					open
					onClose={() => setCreating(false)}
					onSaved={project => {
						setCreating(false);
						router.push(`/w/${ws.slug}/projects/${project.id}`);
					}}
				/>
			) : null}
		</>
	);
}

const stateTones = {
	planned: "secondary",
	started: "info",
	paused: "warning",
	completed: "success",
	canceled: "secondary",
} satisfies Record<ProjectState, BadgeProps["variant"]>;

/** A long description opens in a window, so the statistics and issues stay near the top of the page. */
function ProjectDescription({text}: {text: string}) {
	const titleId = useId();
	const preview = useMemo(() => brief(text), [text]);
	if (preview === null) return <Markdown text={text} />;
	return (
		<div className={own.description}>
			{preview ? <p className={own.preview}>{preview}</p> : null}
			<Dialog>
				<DialogTrigger render={<Button variant="outline" size="sm" />}>{t("Full description")}</DialogTrigger>
				<DialogContent closeLabel={t("Close")} className={`${styles.createDialog} ${own.descriptionDialog}`}>
					<DialogHeader>
						<DialogTitle id={titleId}>{t("Project description")}</DialogTitle>
					</DialogHeader>
					{/* Focusable, so the keyboard scrolls it and the focus does not jump to a link far below. */}
					<div className={own.descriptionText} role="region" aria-labelledby={titleId} tabIndex={0}>
						<Markdown text={text} />
					</div>
				</DialogContent>
			</Dialog>
		</div>
	);
}

export function ProjectPage({id}: {id: string}) {
	const ws = useWorkspace();
	const create = useCreateIssue();
	useFreshProjects();
	const project = ws.projects.find(item => item.id === id);
	usePageProject(project?.id);
	const [agents, reloadAgents] = useAutomation();
	const [editing, setEditing] = useState(false);
	const [integration, setIntegration] = useState(false);
	const [intake, setIntake] = useState(false);
	const [form, setForm] = useState(false);
	const [rules, setRules] = useState(false);
	const [archiving, setArchiving] = useState(false);
	const router = useRouter();
	const closeIntake = useCallback(() => setIntake(false), []);
	const closeForm = useCallback(() => setForm(false), []);
	const filter = useMemo(() => ({project: [id]}), [id]);

	if (!project) {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{t("Project not found")}</EmptyTitle>
					<EmptyDescription>{t("It was deleted or archived, or the link is wrong.")}</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/projects`} />}>
						{t("All projects")}
					</Button>
				</EmptyContent>
			</Empty>
		);
	}

	const archive = async () => {
		try {
			await api.archiveProject(ws.slug, project.id);
			router.replace(`/w/${ws.slug}/projects`);
			toast.add({
				title: t("Project archived"),
				description: <Link href={`/w/${ws.slug}/archive`}>{t("Open archive")}</Link>,
			});
			await ws.reload().catch(() => {});
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not archive the project.")), type: "error"});
		}
	};

	const ready = showProjectSections(project);
	const automation = agents?.automation;
	// The pause of all agent work holds the project too.
	const pauses = automation?.pauses.filter(pause => (pause.projectId ? pause.projectId === project.id : !pause.work && !pause.issue)) ?? [];
	const pausable = ws.isOwner && automation?.projects.includes(project.id) && !pauses.some(pause => pause.projectId);
	return (
		<>
			<title>{`${project.name} · Domovoi`}</title>
			<PageHeader
				title={
					<span className={own.title}>
						<span className={own.titleMark}>
							<LabelMark color={project.color} icon={project.icon} place="title" />
						</span>
						{project.name}
					</span>
				}
				actions={
					<>
						{pausable ? <PauseButton project={project} onPaused={reloadAgents} /> : null}
						<Button variant="ghost" size="icon" aria-label={t("Edit project")} title={t("Edit")} onClick={() => setEditing(true)}>
							<PencilIcon aria-hidden="true" strokeWidth={1.5} />
						</Button>
						<DropdownMenu>
							<DropdownMenuTrigger
								render={<Button variant="ghost" size="icon" aria-label={t("More project actions")} title={t("More")} />}
							>
								<EllipsisIcon aria-hidden="true" strokeWidth={1.5} />
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end">
								{ready ? (
									<>
										<DropdownMenuItem onClick={() => create({projectId: project.id, kind: "evaluation"})}>
											{t("Evaluate project")}
										</DropdownMenuItem>
										{isMeasured(project.type) ? (
											<>
												<DropdownMenuItem onClick={() => create({projectId: project.id, kind: "measurement"})}>
													{t("Measure project")}
												</DropdownMenuItem>
												<DropdownMenuLinkItem render={<Link href={`/w/${ws.slug}/measurements/${project.id}`} />}>
													{t("Project measurements")}
												</DropdownMenuLinkItem>
											</>
										) : null}
										<DropdownMenuLinkItem render={<Link href={`/w/${ws.slug}/branches?project=${project.id}`} />}>
											{t("Branches")}
										</DropdownMenuLinkItem>
										<DropdownMenuLinkItem render={<Link href={`/w/${ws.slug}/test-builds?project=${project.id}`} />}>
											{t("Test builds")}
										</DropdownMenuLinkItem>
										<DropdownMenuLinkItem render={<Link href={`/w/${ws.slug}/shipments?project=${project.id}`} />}>
											{t("Project releases")}
										</DropdownMenuLinkItem>
										<DropdownMenuItem onClick={() => setIntake(true)}>{t("Bug intake")}</DropdownMenuItem>
										<DropdownMenuItem onClick={() => setForm(true)}>{t("Request form")}</DropdownMenuItem>
										{ws.isOwner && <DropdownMenuItem onClick={() => setIntegration(true)}>{t("Integration")}</DropdownMenuItem>}
									</>
								) : null}
								{ws.isOwner && <DropdownMenuItem onClick={() => setRules(true)}>{t("Rules for agents")}</DropdownMenuItem>}
								<DropdownMenuItem onClick={() => setArchiving(true)}>{t("Archive##verb")}</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
						<Confirm
							open={archiving}
							onOpenChange={setArchiving}
							title={t("Archive the project “{name}”?", {name: project.name})}
							description={t("Its issues, videos, 3D models, articles, conversations and recurring issues will be hidden with it, and agents will stop. You can restore the project within {n} day. After that it will be deleted forever with all its files.|Its issues, videos, 3D models, articles, conversations and recurring issues will be hidden with it, and agents will stop. You can restore the project within {n} days. After that it will be deleted forever with all its files.", {n: ws.workspace.archive.deleteAfter})}
							action={t("Archive##verb")}
							onConfirm={() => void archive()}
						/>
					</>
				}
			/>
			<PauseList pauses={pauses} onChange={reloadAgents} />
			{ready ? (
				<div className={own.summary}>
					<div className={own.badges} role="group" aria-label={t("Project properties")}>
						<Badge variant={stateTones[project.state]} title={t("State")}>
							{projectStateNames[project.state]}
						</Badge>
						{project.type ? (
							<Badge variant="secondary" title={t("Type")}>
								{projectTypeNames[project.type]}
							</Badge>
						) : null}
						{project.platforms.map(platform => (
							<Badge key={platform} variant="secondary" title={t("Platform")}>
								{gamePlatformNames[platform]}
							</Badge>
						))}
						{project.engine ? (
							<Badge variant="secondary" title={t("Engine")}>
								{engineNames[project.engine]}
							</Badge>
						) : null}
						{project.framework ? (
							<Badge variant="secondary" title={t("Framework")}>
								{frameworkNames[project.framework]}
							</Badge>
						) : null}
						{project.languages.map(language => (
							<Badge key={language} variant="secondary" title={t("Programming language")}>
								{languageNames[language]}
							</Badge>
						))}
						{project.lead ? (
							<Badge variant="secondary" title={t("Lead")} className={own.person}>
								<UserAvatar user={project.lead} size="sm" />
								<span className={own.badgeText}>{project.lead.name}</span>
							</Badge>
						) : null}
						{project.targetDate ? (
							<Badge variant="secondary" title={t("Target date")}>
								<CalendarIcon aria-hidden="true" data-icon="inline-start" />
								{t("by {day}", {day: formatDay(project.targetDate)})}
							</Badge>
						) : null}
						{project.repository ? (
							<Badge
								variant="secondary"
								title={project.repository}
								render={<a href={project.repository} target="_blank" rel="noopener noreferrer" />}
							>
								{t("Repository")}
								<ExternalLinkIcon aria-hidden="true" data-icon="inline-end" />
							</Badge>
						) : null}
					</div>
					{project.description.trim() ? <ProjectDescription text={project.description} /> : null}
				</div>
			) : null}
			{project.build && !ready ? (
				<ProjectBuild
					key={project.build.identifier}
					identifier={project.build.identifier}
					projectId={project.id}
				/>
			) : null}
			{ready ? (
				<>
					<ProjectStats project={project} />
					<ProjectAssessments key={project.id} projectId={project.id} />
					<ProjectVideos project={project} />
					<h2 className={styles.h2}>{t("Project issues")}</h2>
					<IssuesView
						filter={filter}
						defaults={{projectId: project.id}}
						hide={["project"]}
						storageKey={`domovoi:issue-filters:${project.id}`}
						emptyTitle={t("No issues in this project yet")}
						emptyText={t("Create an issue, or add an existing one to the project on its page.")}
					/>
				</>
			) : null}
			{integration && <IntegrationDialog project={project} onClose={() => setIntegration(false)} />}
			{rules ? <ProjectRulesDialog project={project} onClose={() => setRules(false)} /> : null}
			{intake ? <BugIntakeDialog project={project} onClose={closeIntake} /> : null}
			{form ? <RequestFormDialog project={project} onClose={closeForm} /> : null}
			{editing ? (
				<ProjectDialog open project={project} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
			) : null}
		</>
	);
}
