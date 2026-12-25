"use client";

import {
	ArrowDownIcon,
	ArrowUpIcon,
	ChevronDownIcon,
	ExternalLinkIcon,
	LockIcon,
	MonitorIcon,
	PencilIcon,
	PlusIcon,
} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent, type ReactNode} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/ui/button";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from "@jourloy/00/ui/dropdown-menu";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type AgentRules, type Computer, type Project} from "@/lib/api";
import {computersOf} from "@/lib/automation";
import {rich, t} from "@/lib/language";
import {REPOSITORY} from "@/lib/releases";
import {useAutomation} from "./automation";
import {useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import rungs from "./agent-rules.module.css";
import styles from "./automation.module.css";

const LONGEST = 10_000;
const INSTRUCTIONS = `${REPOSITORY}/blob/main/desktop/prompts/system.md`;

/** The rules of the workspace, read again when something changes; null until they are read and with an older API. */
function useRules(): [AgentRules | null, () => Promise<void>] {
	const {slug} = useWorkspace();
	const [rules, setRules] = useState<AgentRules | null>(null);
	const load = useCallback(() => api.rules(slug).then(setRules, () => undefined), [slug]);
	useEffect(() => void load(), [load]);
	useIssuesChanged(load);
	return [rules, load];
}

/** What agents follow, from what always wins to what gives way, and what an agent is told in the end. */
export function RulesSettings({computers}: {computers: Computer[]}) {
	const ws = useWorkspace();
	const id = useId();
	const [rules, load] = useRules();
	const [editing, setEditing] = useState<Project | "common" | null>(null);
	if (!rules) return null;

	const own = ws.projects.filter(project => rules.projects[project.id]);
	const others = ws.projects.filter(project => !rules.projects[project.id]);
	const close = () => {
		setEditing(null);
		void load();
	};

	return (
		<section className={styles.group} aria-labelledby={`${id}-title`}>
			<div className={styles.groupHead}>
				<h3 id={`${id}-title`} className={styles.groupTitle}>
					{t("Rules for agents")}
				</h3>
				<p className={app.muted}>
					{t("They are the same on every computer. Where two of them disagree, the agent follows the higher one.")}
				</p>
			</div>
			<div className={rungs.order}>
				<p className={rungs.end}>
					<ArrowUpIcon aria-hidden="true" />
					{t("Strongest: wins over everything below")}
				</p>
				<ol className={rungs.ladder} aria-label={t("Rules from the strongest to the weakest")}>
					<Rung
						mark={<LockIcon aria-hidden="true" />}
						title={t("Domovoi’s own instructions")}
						note={t("Always in force")}
						who={t("Domovoi, with updates")}
						action={
							<Button
								variant="ghost"
								size="sm"
								nativeButton={false}
								render={<a href={INSTRUCTIONS} target="_blank" rel="noopener noreferrer" />}
							>
								{t("Read")}
								<ExternalLinkIcon aria-hidden="true" data-icon="inline-end" />
							</Button>
						}
					>
						{t("How to work with the tracker: its commands, statuses and the main branch.")}
					</Rung>
					<Rung mark="1" title={t("The issue")} who={t("Whoever writes the issue")}>
						{t("What this one task asks for.")}
					</Rung>
					<Rung
						mark="2"
						title={t("Rules of the project")}
						who={t("Owner of the workspace")}
						action={
							others.length ? (
								<DropdownMenu>
									<DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
										<PlusIcon aria-hidden="true" data-icon="inline-start" />
										{t("Add")}
									</DropdownMenuTrigger>
									<DropdownMenuContent align="end">
										{others.map(project => (
											<DropdownMenuItem key={project.id} onClick={() => setEditing(project)}>
												{project.name}
											</DropdownMenuItem>
										))}
									</DropdownMenuContent>
								</DropdownMenu>
							) : null
						}
					>
						{t("What is particular to one project.")}
						{own.length ? (
							<span className={rungs.projects}>
								{own.map(project => (
									<Button
										key={project.id}
										variant="outline"
										size="sm"
										aria-label={t("Edit the rules of “{name}”", {name: project.name})}
										onClick={() => setEditing(project)}
									>
										<PencilIcon aria-hidden="true" data-icon="inline-start" />
										<span className={rungs.project}>{project.name}</span>
									</Button>
								))}
							</span>
						) : null}
					</Rung>
					<Rung mark="3" title={t("AGENTS.md or CLAUDE.md")} who={t("Your team, in the repository")}>
						{t("How the code is built, checked and written. Domovoi never changes these files.")}
					</Rung>
					<Rung
						mark="4"
						title={t("Common rules")}
						note={rules.custom ? t("Your own text") : t("Standard text")}
						who={t("Owner of the workspace")}
						action={
							<Button
								variant="outline"
								size="sm"
								aria-label={t("Edit the common rules")}
								onClick={() => setEditing("common")}
							>
								<PencilIcon aria-hidden="true" data-icon="inline-start" />
								{t("Edit")}
							</Button>
						}
					>
						{t("The order of work, commits and language in every project.")}
					</Rung>
				</ol>
				<p className={rungs.end}>
					<ArrowDownIcon aria-hidden="true" />
					{t("Weakest: gives way to everything above")}
				</p>
			</div>
			<ul className={rungs.order}>
				<Rung
					mark={<MonitorIcon aria-hidden="true" />}
					title={t("Notes on a computer")}
					note={t("Outside the order")}
					who={t("Owner of the workspace")}
				>
					{t("Paths and programs of one computer, for the agents on it. They are edited on its card, under “Computers”.")}
				</Rung>
			</ul>
			<p className={app.muted}>
				{t("Every run starts with the latest text. Analyses, evaluations and orders of outside services work without your rules.")}
			</p>
			<RulesPreview computers={computers} saved={rules} />
			{editing === "common" ? <CommonRulesDialog rules={rules} onClose={close} /> : null}
			{editing && editing !== "common" ? <ProjectRulesDialog project={editing} onClose={close} /> : null}
		</section>
	);
}

/** One kind of rules in the order: how strong it is, what it is for and who changes it. */
function Rung({
	mark,
	title,
	note,
	who,
	action,
	children,
}: {
	mark: ReactNode;
	title: string;
	note?: string;
	who: string;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<li className={rungs.rung}>
			<span className={rungs.mark}>{mark}</span>
			<div className={rungs.body}>
				<div className={rungs.head}>
					<h4>{title}</h4>
					{note ? <Badge variant="outline">{note}</Badge> : null}
				</div>
				<div className={rungs.about}>{children}</div>
			</div>
			<p className={rungs.who}>
				<span>{t("Changed by")}</span>
				{who}
			</p>
			<div className={rungs.action}>{action}</div>
		</li>
	);
}

function CommonRulesDialog({rules, onClose}: {rules: AgentRules; onClose: () => void}) {
	const ws = useWorkspace();
	return (
		<RulesDialog
			title={t("Common rules")}
			description={rules.custom ? t("How agents work in every project, on every computer. This is your own text: updates of Domovoi do not change it.") : t("How agents work in every project, on every computer. This is the standard text. It changes with updates of Domovoi until you edit it.")}
			label={t("Common rules for agents")}
			saved={rules.text}
			standard={rules.standard}
			rows={14}
			onSave={text => api.saveRules(ws.slug, text)}
			onClose={onClose}
		/>
	);
}

/** The rules of one project, on top of the common ones. */
export function ProjectRulesDialog({project, onClose}: {project: Project; onClose: () => void}) {
	const ws = useWorkspace();
	const [rules] = useRules();
	const [automation] = useAutomation();
	return (
		<RulesDialog
			title={t("Rules of “{name}”", {name: project.name})}
			description={t("They add to the common rules and win where the two disagree. Keep what describes the code itself in the AGENTS.md of the repository.")}
			label={t("Rules for agents in “{name}”", {name: project.name})}
			saved={rules ? (rules.projects[project.id] ?? "") : null}
			placeholder={t("For example: do not touch the folder Plugins, ask before adding a dependency")}
			onSave={text => api.saveProjectRules(ws.slug, project.id, text)}
			onClose={onClose}
		>
			{rules ? <RulesPreview computers={computersOf(automation)} saved={rules} project={project} /> : null}
		</RulesDialog>
	);
}

/** What the agents on one computer have to know of it. */
export function ComputerNotesDialog({
	computer,
	onSave,
	onClose,
}: {
	computer: Computer;
	onSave: (notes: string) => Promise<void>;
	onClose: () => void;
}) {
	return (
		<RulesDialog
			title={t("Notes on “{name}”", {name: computer.name})}
			description={t("Agents get them only on this computer: where the programs are, what it lacks, what must not be touched.")}
			label={t("Notes for agents on this computer")}
			saved={computer.notes ?? ""}
			longest={2000}
			placeholder={t("For example: Unity is in D:\\Unity, there is no graphics card, leave the folder D:\\Work alone")}
			onSave={onSave}
			onClose={onClose}
		/>
	);
}

/** One text for agents, edited in a dialog so that the page itself stays short. */
function RulesDialog({
	title,
	description,
	label,
	saved,
	standard,
	longest = LONGEST,
	rows = 8,
	placeholder,
	onSave,
	onClose,
	children,
}: {
	title: string;
	description: string;
	label: string;
	/** null until it is read. */
	saved: string | null;
	/** The text to go back to, if there is one. */
	standard?: string;
	longest?: number;
	rows?: number;
	placeholder?: string;
	onSave: (text: string) => Promise<void>;
	onClose: () => void;
	children?: ReactNode;
}) {
	const [draft, setDraft] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const text = draft ?? saved ?? "";

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			await onSave(text.trim());
			toast.add({title: t("Saved")});
			onClose();
		} catch (cause) {
			setError(errorText(cause, t("Could not save the text. Try again.")));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<form className={app.createForm} onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>{description}</DialogDescription>
					</DialogHeader>
					<Textarea
						aria-label={label}
						value={text}
						rows={rows}
						maxLength={longest}
						disabled={saved === null}
						placeholder={placeholder}
						onChange={event => setDraft(event.target.value)}
					/>
					{children}
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						{standard === undefined || text.trim() === standard ? null : (
							<Button
								type="button"
								variant="ghost"
								className={rungs.standard}
								disabled={busy}
								onClick={() => setDraft(standard)}
							>
								{t("Use the standard text")}
							</Button>
						)}
						<Button type="button" variant="outline" onClick={onClose}>
							{t("Cancel")}
						</Button>
						<Button
							type="submit"
							disabled={saved === null || text.trim() === saved || busy}
							aria-busy={busy || undefined}
						>
							{t("Save")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** The saved rules as an agent gets them, put together by the API. */
function RulesPreview({
	computers,
	saved,
	project,
}: {
	computers: Computer[];
	/** Read again when these change. */
	saved: AgentRules;
	/** Without it the project is chosen here. */
	project?: Project;
}) {
	const ws = useWorkspace();
	const id = useId();
	const [open, setOpen] = useState(false);
	const [picked, setPicked] = useState("");
	const [place, setPlace] = useState("");
	const [text, setText] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const projectId = project?.id ?? picked;
	const computer = computers.find(item => item.id === place) ?? computers[0];
	const computerId = computer?.id ?? "";
	const notes = computer?.notes;

	useEffect(() => {
		if (!open) return;
		let alive = true;
		api.rulesText(ws.slug, projectId, computerId).then(
			answer => {
				if (!alive) return;
				setText(answer.text);
				setError(null);
			},
			cause => alive && setError(errorText(cause, t("Could not read the rules. Try again.")))
		);
		return () => {
			alive = false;
		};
	}, [open, ws.slug, projectId, computerId, notes, saved]);

	return (
		<Collapsible open={open} onOpenChange={setOpen}>
			<CollapsibleTrigger type="button" className={styles.notesTrigger}>
				<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				<span>{t("Show what an agent gets")}</span>
			</CollapsibleTrigger>
			<CollapsibleContent>
				<div className={styles.notes}>
					{project && computers.length < 2 ? null : (
						<div className={styles.scope}>
							{project ? null : (
								<Field className={styles.scopeField}>
									<FieldLabel htmlFor={`${id}-project`}>{t("Project")}</FieldLabel>
									<NativeSelect id={`${id}-project`} value={picked} onChange={event => setPicked(event.target.value)}>
										<NativeSelectOption value="">{t("No project")}</NativeSelectOption>
										{ws.projects.map(item => (
											<NativeSelectOption key={item.id} value={item.id}>
												{item.name}
											</NativeSelectOption>
										))}
									</NativeSelect>
								</Field>
							)}
							{computers.length > 1 ? (
								<Field className={styles.scopeField}>
									<FieldLabel htmlFor={`${id}-computer`}>{t("Computer")}</FieldLabel>
									<NativeSelect id={`${id}-computer`} value={computerId} onChange={event => setPlace(event.target.value)}>
										{computers.map(item => (
											<NativeSelectOption key={item.id} value={item.id}>
												{item.name}
											</NativeSelectOption>
										))}
									</NativeSelect>
								</Field>
							) : null}
						</div>
					)}
					{error ? <FieldError>{error}</FieldError> : null}
					{text === null ? null : (
						<pre className={styles.preview} tabIndex={0} aria-label={t("Rules as an agent gets them")}>
							{text || t("There are no rules: the agent gets only its task.")}
						</pre>
					)}
					<p className={app.muted}>
						{rich("This is the saved text. The app adds <a>Domovoi’s own instructions</a> and the task, and the agent reads the AGENTS.md or CLAUDE.md of the project by itself.", {a: text => <a href={INSTRUCTIONS} target="_blank" rel="noopener noreferrer">{text}</a>})}
					</p>
				</div>
			</CollapsibleContent>
		</Collapsible>
	);
}
