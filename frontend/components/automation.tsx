"use client";

import {ChevronDownIcon, CircleHelpIcon, PlayIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent, type ReactNode} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/ui/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {
	Popover,
	PopoverContent,
	PopoverHeader,
	PopoverTitle,
	PopoverTrigger,
} from "@jourloy/00/ui/popover";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/ui/select";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {
	api,
	errorText,
	type Automation,
	type AutomationInput,
	type Computer,
	type PathStep,
	type User,
} from "@/lib/api";
import {
	backText,
	commonReport,
	computersOf,
	computerTrouble,
	effortName,
	inputOf,
	isUnchecked,
	limitOf,
	modeName,
	sameInput,
	type AutomationState,
} from "@/lib/automation";
import {ago} from "@/lib/format";
import {inside, rich, t} from "@/lib/language";
import {roleName, teamOf} from "@/lib/roles";
import {PauseButton, PauseList} from "./agent-pauses";
import {useIssuesChanged} from "./create-issue";
import {RulesSettings} from "./agent-rules";
import {Devices} from "./devices";
import {UserAvatar} from "./icons";
import {LabelMark} from "./label";
import {kindName, TaskPath} from "./task-path";
import {useRoles} from "./use-roles";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import pauses from "./agent-pauses.module.css";
import styles from "./automation.module.css";

/** A computer that went silent sends no event, so the page asks on its own too. */
const REFRESH_MS = 30_000;

/** How agents work and what the computer has reported, kept fresh, and a way to read it again; null until it is read. */
export function useAutomation(active = true): [AutomationState | null, () => Promise<void>] {
	const {slug} = useWorkspace();
	const [state, setState] = useState<AutomationState | null>(null);
	const load = useCallback(async () => {
		// What is on the screen stays while the service does not answer.
		if (active) await api.automation(slug).then(setState, () => undefined);
	}, [slug, active]);
	useEffect(() => {
		void load();
		const timer = setInterval(load, REFRESH_MS);
		return () => clearInterval(timer);
	}, [load]);
	useIssuesChanged(load);
	return [state, load];
}

export function AutomationSettings() {
	const ws = useWorkspace();
	const [state, load] = useAutomation();
	const {reload} = ws;
	// The app may have added agents and their statuses since the workspace was read.
	const automation = state?.automation;
	const unknown =
		automation?.agents.some(agent => !ws.member(agent.id)) ||
		[automation?.path ?? [], ...Object.values(automation?.projectPaths ?? {})]
			.flat()
			.some(step => !ws.status(step.statusId));
	useEffect(() => {
		if (unknown) reload().catch(() => undefined);
	}, [unknown, reload]);
	if (!state) return null;
	const computers = computersOf(state);
	return (
		<section className={app.stack} aria-labelledby="automation-title">
			<h2 id="automation-title" className={app.h2}>
				{t("How agents work")}
			</h2>
			<p className={app.muted}>
				{t("The Domovoi app applies these settings on your computers. The app itself keeps the sign-in, the project folders and the paths to agent programs.")}
			</p>
			<ComputerState automation={state.automation} computers={computers} onChange={load} />
			<LimitList automation={state.automation} computers={computers} />
			{state.automation ? <PauseList pauses={state.automation.pauses ?? []} onChange={load} /> : null}
			{computers.length ? <Devices computers={computers} onChange={load} /> : null}
			<RulesSettings computers={computers} />
			{state.automation ? (
				<SettingsForm
					key={ws.slug}
					automation={state.automation}
					computers={computers}
					onSaved={load}
				/>
			) : null}
		</section>
	);
}

/** Whether the computers are on and what they are busy with, and the pause of all work. */
export function ComputerState({
	automation,
	computers,
	onChange,
}: {
	automation: Automation | null;
	computers: Computer[];
	onChange: () => Promise<void>;
}) {
	const ws = useWorkspace();
	const online = computers.filter(computer => computer.online);
	// The last one to be heard of, for when none is on.
	const computer = online[0] ?? computers.toSorted((a, b) => (b.reportedAt ?? "").localeCompare(a.reportedAt ?? ""))[0];
	const version = computers.length === 1 && computer?.version ? t(" Domovoi {version}.", {version: computer.version}) : "";
	const all = automation?.paused ?? false;
	const resting = online.filter(item => item.pausedAt);
	const paused = all || (resting.length > 0 && resting.length === online.length);
	const [busy, setBusy] = useState(false);

	// The pause of everything goes, or else those of the computers; those of a project, a kind of work or an issue stay.
	const resume = async () => {
		setBusy(true);
		try {
			if (all) await api.pauseAgents(ws.slug, false);
			else await Promise.all(resting.map(item => api.pauseComputer(ws.slug, item.id, false)));
			await onChange();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not resume the work.")), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	const running = online
		.flatMap(item => item.agents)
		.reduce((sum, agent) => sum + agent.running.length, 0);
	const some = [
		!paused && resting.length ? t(" Paused: {resting}.", {resting: resting.map(item => item.name).join(", ")}) : "",
		!paused && automation?.pauses?.length ? t(" Some work is paused, see the list below.") : "",
	].join("");
	return (
		<div className={styles.computer}>
			<Badge variant={computer?.online ? (paused ? "warning" : "success") : "outline"}>
				{!computer
					? t("Not connected")
					: !computer.online
						? t("Offline")
						: paused
							? t("Paused")
							: t("Online")}
			</Badge>
			<p>
				{!computer?.reportedAt ? (
					<>
						{t("The app has not reported on its agents yet. Install the latest version of Domovoi, sign in there and wait for the first check.{part}", {part: automation ? null : t(" The initial settings will appear here on their own.")})}
					</>
				) : !computer.online ? (
					t("Last report from the app: {ago}. It will apply changes when it starts again.", {ago: ago(computer.reportedAt)})
				) : paused ? (
					running ? t("Agents do not pick up new issues, in progress: {running}.{version}", {running, version}) : t("Agents do not pick up new issues.{version}", {version})
				) : (
					`${running ? t("Issues in progress: {running}", {running}) : t("Agents are waiting for issues")}.${some}${version}`
				)}
			</p>
			{automation && ws.isOwner ? (
				<>
					{/* Also while all work is paused: a project paused now stays so after the rest is resumed. */}
					<PauseButton onPaused={onChange} />
					{paused ? (
						<Button
							variant="outline"
							size="sm"
							disabled={busy}
							aria-busy={busy || undefined}
							onClick={() => void resume()}
						>
							<PlayIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Resume")}
						</Button>
					) : null}
				</>
			) : null}
		</div>
	);
}

/** The agents that wait for their subscription limits to reset, and what becomes of their issues. */
function LimitList({automation, computers}: {automation: Automation | null; computers: Computer[]}) {
	const ws = useWorkspace();
	const waiting = (automation?.agents ?? []).flatMap(agent =>
		computers.flatMap(computer => {
			const user = ws.member(agent.id);
			const limit = agent.enabled ? limitOf(computer, agent.id) : null;
			return user && limit ? [{...agent, user, computer, limit}] : [];
		})
	);
	if (!waiting.length) return null;
	return (
		<ul className={pauses.list} aria-label={t("Subscription limits reached")}>
			{waiting.map(({id, user, computer, limit, fallbackId}) => {
				const other = automation?.agents.find(agent => agent.id === fallbackId);
				const stands =
					other?.enabled && !computerTrouble(computer, other.id) && !limitOf(computer, other.id);
				return (
					<li key={`${computer.id} ${id}`} className={pauses.row}>
						<Badge variant="warning">{t("Limit")}</Badge>
						<div className={pauses.what}>
							<span className={styles.back}>
								{user.name} {backText(limit)}
								{computers.length > 1 ? t(" on “{name}”", {name: computer.name}) : ""}
							</span>
							<span className={pauses.muted}>
								{stands ? t("The subscription limit is reached. {name} picks up the issues for now.", {name: ws.member(other.id)?.name ?? t("Another agent")}) : t("The subscription limit is reached. The agent's issues are waiting.")}
							</span>
						</div>
					</li>
				);
			})}
		</ul>
	);
}

/** A list of one choice. `none` adds an empty one. */
function Choice({
	label,
	value,
	options,
	none,
	note,
	onChange,
}: {
	label: string;
	value: string | null;
	options: {value: string; label: string}[];
	none?: string;
	note?: ReactNode;
	onChange: (value: string | null) => void;
}) {
	const id = useId();
	// What is chosen stays in the list even if the computer does not offer it any more.
	const known = !value || options.some(option => option.value === value);
	const items = [
		...(none !== undefined || !value ? [{value: "", label: none ?? t("Select")}] : []),
		...(known || !value ? [] : [{value, label: value}]),
		...options,
	];
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Select items={items} value={value ?? ""} onValueChange={next => onChange(next || null)}>
				<SelectTrigger id={id}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent alignItemWithTrigger={false}>
					{items.map(item => (
						<SelectItem key={item.value} value={item.value}>
							{item.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{note}
		</Field>
	);
}

/** A number that can be switched off: `null` is no limit. */
function Limit({
	label,
	value,
	max,
	initial,
	onChange,
}: {
	label: string;
	value: number | null;
	max: number;
	initial: number;
	onChange: (value: number | null) => void;
}) {
	const id = useId();
	return (
		<div>
			<label className={styles.check} htmlFor={`${id}-on`}>
				<Checkbox
					id={`${id}-on`}
					checked={value !== null}
					onCheckedChange={on => onChange(on ? initial : null)}
				/>
				{label}
			</label>
			{value === null ? null : (
				<Input
					type="number"
					min={1}
					max={max}
					required
					aria-label={label}
					value={value || ""}
					onChange={event => onChange(Number(event.target.value))}
				/>
			)}
		</div>
	);
}

/** The groups of the form, each saved on its own: what it sends of the settings. */
const PARTS = {
	agents: ["agents"],
	path: ["path", "projectPaths"],
	projects: ["projects", "computerId", "projectComputers", "projectHelpers", "pushMain"],
	limits: ["maxParallel", "maxHeavy", "heavyAuto", "heavyMinutes", "memoryGuard", "maxPerProject", "maxRunsPerDay"],
} as const satisfies Record<string, readonly (keyof AutomationInput)[]>;
type Part = keyof typeof PARTS;

/** How a group saves what has been changed in it. */
type Saving = {
	dirty: boolean;
	/** This group is being saved. */
	busy: boolean;
	/** Another group is: one at a time, so that neither sends the other's old settings. */
	locked: boolean;
	error: string | null;
	onSave: () => void;
	onCancel: () => void;
};

function SettingsForm({
	automation,
	computers,
	onSaved,
}: {
	automation: Automation;
	computers: Computer[];
	onSaved: () => Promise<void>;
}) {
	const ws = useWorkspace();
	const saved = inputOf(automation);
	const [roles] = useRoles();
	/** Only what has been changed here: the rest shows the saved settings, whoever changes them. */
	const [draft, setDraft] = useState<Partial<AutomationInput>>({});
	const [busy, setBusy] = useState<Part | null>(null);
	const [errors, setErrors] = useState<Partial<Record<Part, string>>>({});

	const input = {...saved, ...draft};
	const change = (part: Partial<AutomationInput>) => setDraft(old => ({...old, ...part}));
	const changeAgent = (agentId: string, part: Partial<AutomationInput["agents"][number]>) =>
		change({
			agents: input.agents.map(agent => (agent.id === agentId ? {...agent, ...part} : agent)),
		});

	const agents = input.agents.flatMap(agent => {
		const user = ws.member(agent.id);
		return user ? [{...agent, user}] : [];
	});

	/** The saved settings with the changes of one group. */
	const withPart = (part: Part): AutomationInput => {
		const changed = PARTS[part].filter(key => key in draft).map(key => [key, draft[key]]);
		return {...saved, ...Object.fromEntries(changed)};
	};
	const drop = (part: Part) =>
		setDraft(old =>
			Object.fromEntries(
				Object.entries(old).filter(([key]) => !(PARTS[part] as readonly string[]).includes(key)),
			) as Partial<AutomationInput>,
		);
	const save = async (part: Part) => {
		setBusy(part);
		setErrors(old => ({...old, [part]: undefined}));
		try {
			await api.saveAutomation(ws.slug, withPart(part));
			// An agent may have got a status of its own.
			await Promise.all([onSaved(), ws.reload()]);
			toast.add({title: t("Agent settings saved")});
			drop(part);
		} catch (cause) {
			setErrors(old => ({
				...old,
				[part]: errorText(cause, t("Could not save the settings. Try again.")),
			}));
		} finally {
			setBusy(null);
		}
	};
	const saving = (part: Part): Saving => ({
		dirty: !sameInput(withPart(part), saved),
		busy: busy === part,
		locked: busy !== null && busy !== part,
		error: errors[part] ?? null,
		onSave: () => void save(part),
		onCancel: () => drop(part),
	});

	return (
		<div className={styles.form}>
			<Group
				title={t("Agents")}
				note={t("Who picks up issues and what they work with. The issue path sets where an agent takes issues and where it moves them.")}
				saving={saving("agents")}
			>
				{agents.length ? (
					<div className={styles.agents}>
						{agents.map(({user, ...agent}) => (
							<AgentCard
								key={agent.id}
								user={user}
								others={agents.filter(other => other.id !== agent.id).map(other => other.user)}
								agent={agent}
								saved={saved.agents.find(item => item.id === agent.id)}
								roles={teamOf(roles?.roles ?? [], null).filter(role => role.hands.some(hand => hand.agentId === agent.id)).map(roleName)}
								input={input}
								computers={computers}
								onChange={part => changeAgent(agent.id, part)}
							/>
						))}
					</div>
				) : (
					<p className={app.muted}>
						{t("No agents yet. Sign in to the Domovoi app and it will add them.")}
					</p>
				)}
			</Group>

			<PathSettings input={input} agents={agents} saving={saving("path")} onChange={change} />

			<Group
				title={t("Projects")}
				note={computers.length > 1 ? t("Agents take issues and videos only from the selected projects. One computer works on a project unless you share it with others. If you hand the project to another one, its runs in progress stop. While its computers are offline, the issues of the project wait for them. If the Domovoi app has no path for a project, agents work in the user's home folder. Creating a new project does not start without a folder.") : t("Agents take issues and videos only from the selected projects. If the Domovoi app has no path for a project, agents work in the user's home folder. Creating a new project does not start without a folder.")}
				saving={saving("projects")}
			>
				<ProjectChecks input={input} computers={computers} onChange={change} />
				<MainChecks input={input} onChange={change} />
			</Group>

			<LimitSettings input={input} several={computers.length > 1} saving={saving("limits")} onChange={change} />
		</div>
	);
}

/** A part of the settings under its own heading, saved with its own button. */
function Group({
	title,
	note,
	saving,
	showSave = true,
	children,
}: {
	title: ReactNode;
	note?: ReactNode;
	saving: Saving;
	/** A folded group shows the button once it is open or has changes. */
	showSave?: boolean;
	children: ReactNode;
}) {
	const id = useId();
	const submit = (event: FormEvent) => {
		event.preventDefault();
		saving.onSave();
	};
	return (
		<form className={styles.group} aria-labelledby={id} onSubmit={submit}>
			<div className={styles.groupHead}>
				<h3 id={id} className={styles.groupTitle}>
					{title}
				</h3>
				{note ? <p className={app.muted}>{note}</p> : null}
			</div>
			{children}
			{showSave || saving.dirty ? <SaveBar {...saving} /> : null}
		</form>
	);
}

function SaveBar({dirty, busy, locked, error, onCancel}: Saving) {
	return (
		<div className={styles.save}>
			{error ? <FieldError>{error}</FieldError> : null}
			{dirty ? <p className={app.muted}>{t("You have unsaved changes.")}</p> : null}
			<div className={styles.saveActions}>
				{dirty ? (
					<Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
						{t("Cancel")}
					</Button>
				) : null}
				<Button type="submit" disabled={!dirty || busy || locked} aria-busy={busy || undefined}>
					{t("Save")}
				</Button>
			</div>
		</div>
	);
}

function AgentCard({
	user,
	others,
	agent,
	saved,
	roles,
	input,
	computers,
	onChange,
}: {
	user: User;
	/** The other agents of the workspace. */
	others: User[];
	agent: AutomationInput["agents"][number];
	saved?: AutomationInput["agents"][number];
	/** Its roles in the team of the workspace. */
	roles: string[];
	input: AutomationInput;
	computers: Computer[];
	onChange: (part: Partial<AutomationInput["agents"][number]>) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const report = commonReport(computers, agent.id);
	const troubles = computers.map(computer => ({computer, text: computerTrouble(computer, agent.id)}));
	// One computer where the agent can work is enough for it to be ready.
	const trouble = troubles.every(item => item.text);
	const notes = troubles.filter(item => item.text && item.computer.online);
	const limits = computers.flatMap(computer => {
		const limit = limitOf(computer, agent.id);
		return limit ? [{computer, limit}] : [];
	});
	// The same goes for a limit: an agent that can work on another computer is not out of it.
	const limited = limits.length > 0 && troubles.every(item => item.text || limitOf(item.computer, agent.id));
	const running = report?.running ?? [];
	const defaultMode = report?.modes[0];

	// Where the agent acts: in the common path, and in how many projects of their own.
	const mine = (step: PathStep) => (!step.who && step.agentId === agent.id) || step.memberIds.includes(agent.id);
	const common = input.path.filter(mine);
	const given = input.path.some(step => step.who === "performer");
	const elsewhere = Object.values(input.projectPaths).filter(steps => steps.some(mine)).length;
	const status = (statusId: string) => ws.status(statusId)?.name ?? t("deleted status");

	return (
		<div className={styles.agent} role="group" aria-labelledby={`${id}-name`}>
			<div className={styles.agentHead}>
				<UserAvatar user={user} size="lg" />
				<h4 id={`${id}-name`}>{user.name}</h4>
				<Badge
					className={styles.agentState}
					variant={
						running.length || (!trouble && !limited && saved?.enabled)
							? "success"
							: saved?.enabled
								? "warning"
								: "outline"
					}
				>
					{running.length
						? t("Working")
						: !saved?.enabled
							? t("Off")
							: trouble
								? t("Unavailable")
								: limited
									? t("Limit")
									: t("Ready")}
				</Badge>
			</div>
			<label className={styles.check} htmlFor={`${id}-enabled`}>
				<Checkbox
					id={`${id}-enabled`}
					checked={agent.enabled}
					onCheckedChange={enabled => onChange({enabled})}
				/>
				{t("Picks up issues")}
			</label>
			{/* The fields go first: cards side by side keep them on one line, whatever the notes below say. */}
			{agent.enabled ? (
				<div className={styles.agentFields}>
					<Choice
						label={t("Model")}
						value={agent.model}
						options={(report?.models ?? []).map(model => ({value: model, label: model}))}
						none={report?.defaultModel ? t("Default: {defaultModel}", {defaultModel: report.defaultModel}) : t("Default")}
						onChange={model => onChange({model: model ?? ""})}
					/>
					<Choice
						label={t("Permission mode")}
						value={agent.mode}
						options={(report?.modes ?? []).map(mode => ({
							value: mode,
							label: modeName(mode),
						}))}
						none={defaultMode ? t("Default: {modeName}", {modeName: modeName(defaultMode)}) : t("Default")}
						onChange={mode => onChange({mode: mode ?? ""})}
					/>
					{report?.efforts.length || agent.effort ? (
						<Choice
							label={t("Reasoning")}
							value={agent.effort}
							options={(report?.efforts ?? []).map(effort => ({
								value: effort,
								label: effortName(effort),
							}))}
							none={
								report?.defaultEffort
									? t("Default: {effortName}", {effortName: effortName(report.defaultEffort)})
									: t("Default")
							}
							onChange={effort => onChange({effort: effort ?? ""})}
						/>
					) : null}
					{others.length ? (
						<Choice
							label={t("When the limit is reached, issues go to")}
							value={agent.fallbackId}
							options={others.map(other => ({value: other.id, label: other.name}))}
							none={t("No one, issues wait")}
							onChange={fallbackId => onChange({fallbackId})}
						/>
					) : null}
				</div>
			) : null}
			{running.length ? (
				<p className={app.muted}>
					{t("Working on:")}{" "}
					{running.map((identifier, index) => (
						<span key={identifier}>
							{index ? ", " : ""}
							{/^[a-f0-9-]{36}$/.test(identifier) ? (
								<Link href={`/w/${ws.slug}/analysis/${identifier}`}>{t("Analysis")}</Link>
							) : (
								<Link href={`/w/${ws.slug}/issue/${identifier}`}>{identifier}</Link>
							)}
						</span>
					))}
				</p>
			) : null}
			{notes.map(({computer, text}) => (
				<p key={computer.id} className={app.muted}>
					{computers.length > 1 ? `${computer.name}: ` : ""}
					{text}
				</p>
			))}
			{saved?.enabled
				? limits.map(({computer, limit}) => (
						<p key={computer.id} className={app.muted}>
							{computers.length > 1 ? t("{name}: subscription limit reached, the agent {backText}.", {name: computer.name, backText: backText(limit)}) : t("Subscription limit reached, the agent {backText}.", {backText: backText(limit)})}
						</p>
					))
				: null}
			{agent.enabled ? (
				<>
					<p className={app.muted}>
						{common.length
							? t("In the common path: {common}.", {common: common.map(step => t("{kindName} from “{status}”", {kindName: inside(kindName(step.kind)), status: status(step.statusId)})).join(", ")})
							: given
								? roles.length
									? t("In the team: {roles}.", {roles: roles.join(", ")})
									: t("Takes only the issues given to it by name. Add it to a role in the team, and it gets the role's issues too.")
							: elsewhere
								? t("The common path has no steps for this agent.")
								: saved?.enabled
									? t("The issue path has no steps for this agent, so it picks up nothing. Add a step for it.")
									: t("After you save, the common path gets the status “{name}” and a work step from it.", {name: user.name})}
						{elsewhere ? t(" Projects whose own path includes this agent: {elsewhere}.", {elsewhere}) : ""}
					</p>
					{isUnchecked(agent.mode) ? (
						<p className={styles.warning}>
							{rich("<b>No checks.</b> The agent can run any command on the computer without asking anyone.", {b: text => <strong>{text}</strong>})}
						</p>
					) : null}
				</>
			) : null}
		</div>
	);
}

/** The common path, or the path of one project: its own one, or the common one it follows. */
function PathSettings({
	input,
	agents,
	saving,
	onChange,
}: {
	input: AutomationInput;
	agents: (AutomationInput["agents"][number] & {user: User})[];
	saving: Saving;
	onChange: (part: Partial<AutomationInput>) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	/** The project whose path is shown; "" — the common one. */
	const [scope, setScope] = useState("");
	const projects = [...ws.projects].sort((a, b) => a.name.localeCompare(b.name, "en"));
	const project = projects.find(item => item.id === scope);
	const own = project ? input.projectPaths[project.id] : undefined;
	const ownCount = Object.keys(input.projectPaths).length;
	const pathAgents = agents.map(({id, user, enabled}) => ({id, user, enabled}));

	const setOwn = (on: boolean) => {
		if (!project) return;
		const {[project.id]: dropped, ...rest} = input.projectPaths;
		void dropped;
		onChange({projectPaths: on ? {...input.projectPaths, [project.id]: input.path} : rest});
	};

	return (
		<Group
			title={t("Issue path")}
			note={t("What happens to an issue in each status: which agent picks it up and where it moves it. A person moves issues out of a status that has no step.")}
			saving={saving}
		>
			<div className={styles.scope}>
				<Field className={styles.scopeField}>
					<FieldLabel htmlFor={`${id}-scope`}>{t("Path for")}</FieldLabel>
					<NativeSelect
						id={`${id}-scope`}
						value={scope}
						onChange={event => setScope(event.target.value)}
					>
						<NativeSelectOption value="">
							{ownCount ? t("Common path — projects without their own") : t("Common path — all projects")}
						</NativeSelectOption>
						{projects.map(item => (
							<NativeSelectOption key={item.id} value={item.id}>
								{item.name}
								{input.projectPaths[item.id] ? t(" — own path") : ""}
							</NativeSelectOption>
						))}
					</NativeSelect>
				</Field>
				{project ? (
					<label className={styles.check} htmlFor={`${id}-own`}>
						<Checkbox id={`${id}-own`} checked={Boolean(own)} onCheckedChange={setOwn} />{t("The project has its own path")}
					</label>
				) : null}
			</div>
			{project && !own ? (
				<p className={app.muted}>
					{t("“{name}” follows the common path. Select “The project has its own path” to change the path for this project only: it starts as a copy of the common one.", {name: project.name})}
				</p>
			) : null}
			{project ? (
				<TaskPath
					steps={own ?? input.path}
					agents={pathAgents}
					countIn={[project.id]}
					onChange={
						own
							? steps =>
									onChange({
										projectPaths: {...input.projectPaths, [project.id]: steps},
									})
							: undefined
					}
				/>
			) : (
				<TaskPath
					steps={input.path}
					agents={pathAgents}
					countIn={input.projects.filter(item => !input.projectPaths[item])}
					onChange={path => onChange({path})}
				/>
			)}
			{scope === "" && ownCount ? (
				<p className={app.muted}>
					{t("Projects with their own path: {projects}. Changes to the common path do not affect them.", {projects: projects
						.filter(item => input.projectPaths[item.id])
						.map(item => item.name)
						.join(", ")})}
				</p>
			) : null}
		</Group>
	);
}

function ProjectChecks({
	input,
	computers,
	onChange,
}: {
	input: AutomationInput;
	computers: Computer[];
	onChange: (part: Partial<AutomationInput>) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	if (!ws.projects.length)
		return (
			<p className={app.muted}>
				{rich("No projects yet. <a>Create project</a>", {a: text => <Link href={`/w/${ws.slug}/projects`}>{text}</Link>})}
			</p>
		);
	const main = computers.find(item => item.id === input.computerId) ?? computers[0];
	const several = computers.length > 1;
	const give = (projectId: string, computerId: string) => {
		const {[projectId]: dropped, ...rest} = input.projectComputers;
		void dropped;
		const helpers = (input.projectHelpers[projectId] ?? []).filter(item => item !== (computerId || main.id));
		onChange({
			projectComputers: computerId ? {...rest, [projectId]: computerId} : rest,
			projectHelpers: {...input.projectHelpers, [projectId]: helpers},
		});
	};
	/** The new main computer comes first in the projects it helped with. */
	const lead = (computerId: string) =>
		onChange({
			computerId,
			projectHelpers: Object.fromEntries(
				Object.entries(input.projectHelpers).map(([projectId, list]) => [
					projectId,
					input.projectComputers[projectId] ? list : list.filter(item => item !== computerId),
				])
			),
		});
	const firstOf = (projectId: string) =>
		computers.find(item => item.id === input.projectComputers[projectId]) ?? main;
	/** Computers meet only on the server, so sharing a project turns finishing work there on. */
	const help = (projectId: string, computerId: string, on: boolean) => {
		const others = (input.projectHelpers[projectId] ?? []).filter(item => item !== computerId);
		onChange({
			projectHelpers: {...input.projectHelpers, [projectId]: on ? [...others, computerId] : others},
			...(on && !input.pushMain.includes(projectId) ? {pushMain: [...input.pushMain, projectId]} : {}),
		});
	};
	const check = (project: (typeof ws.projects)[number]) => {
		const computer = firstOf(project.id);
		return (
			<label key={project.id} className={styles.check} htmlFor={`${id}-${project.id}`}>
				<Checkbox
					id={`${id}-${project.id}`}
					checked={input.projects.includes(project.id)}
					onCheckedChange={on =>
						onChange({
							projects: on
								? [...input.projects, project.id]
								: input.projects.filter(item => item !== project.id),
						})
					}
				/>
				<LabelMark color={project.color} icon={project.icon} />
				<span>
					{project.name}
					{input.projects.includes(project.id) &&
					computer?.reportedAt &&
					!computer.projects.includes(project.id) ? (
						<span className={styles.checkNote}>
							{" "}
							{" "}{t("— no path set, add it in the app")}
						</span>
					) : input.projectPaths[project.id] ? (
						<span className={styles.checkNote}> {t("— own path")}</span>
					) : null}
				</span>
			</label>
		);
	};
	const projects = [...ws.projects].sort((a, b) => a.name.localeCompare(b.name, "en"));
	if (!several) return <div className={styles.checks}>{projects.map(check)}</div>;
	return (
		<>
			<Field className={styles.scopeField}>
				<FieldLabel htmlFor={`${id}-main`}>{t("Main computer")}</FieldLabel>
				<NativeSelect
					id={`${id}-main`}
					value={main.id}
					aria-describedby={`${id}-main-note`}
					onChange={event => lead(event.target.value)}
				>
					{computers.map(item => (
						<NativeSelectOption key={item.id} value={item.id}>
							{item.name}
						</NativeSelectOption>
					))}
				</NativeSelect>
				<p id={`${id}-main-note`} className={app.muted}>
					{t("Takes new projects, projects with no computer chosen, and analyses of markets and ideas.")}
				</p>
			</Field>
			<div className={styles.shares}>
				{projects.map(project => (
					<div key={project.id} className={styles.share}>
						{check(project)}
						{input.projects.includes(project.id) ? (
							<NativeSelect
								className={styles.shareDevice}
								aria-label={t("Computer for project {name}", {name: project.name})}
								value={input.projectComputers[project.id] ?? ""}
								onChange={event => give(project.id, event.target.value)}
							>
								<NativeSelectOption value="">{t("Main: {name}", {name: main.name})}</NativeSelectOption>
								{computers.map(item => (
									<NativeSelectOption key={item.id} value={item.id}>
										{item.name}
									</NativeSelectOption>
								))}
							</NativeSelect>
						) : null}
						{input.projects.includes(project.id) ? (
							<div className={styles.helpers} role="group" aria-label={t("Computers that help with {name}", {name: project.name})}>
								<span className={styles.checkNote}>{t("Shared with")}</span>
								{computers
									.filter(item => item.id !== firstOf(project.id).id)
									.map(item => {
										const on = (input.projectHelpers[project.id] ?? []).includes(item.id);
										const old = [item, firstOf(project.id)].find(one => one.reportedAt && !one.leases);
										return (
											<label key={item.id} className={styles.check} htmlFor={`${id}-${project.id}-${item.id}`}>
												<Checkbox
													id={`${id}-${project.id}-${item.id}`}
													checked={on}
													onCheckedChange={value => help(project.id, item.id, value === true)}
												/>
												<span>
													{item.name}
													{on && old ? (
														<span className={styles.checkNote}> {t("— update the app on {name}", {name: old.name})}</span>
													) : on && item.reportedAt && !item.projects.includes(project.id) ? (
														<span className={styles.checkNote}> {t("— no path set, add it in the app")}</span>
													) : null}
												</span>
											</label>
										);
									})}
							</div>
						) : null}
					</div>
				))}
			</div>
			<p className={app.muted}>
				{t("Computers that share a project need its folder each. A new issue goes to whichever has a free place first, and goes on where it was begun. Its commits are saved on the git server every few minutes, so if that computer is silent for 15 minutes, another one goes on from them. Councils, measurements and analyses stay on the computer chosen for the project.")}
			</p>
		</>
	);
}

/** The projects agents work in whose issues are finished only in the main branch on the server. */
function MainChecks({
	input,
	onChange,
}: {
	input: AutomationInput;
	onChange: (part: Partial<AutomationInput>) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const projects = ws.projects
		.filter(item => input.projects.includes(item.id))
		.sort((a, b) => a.name.localeCompare(b.name, "en"));
	if (!projects.length) return null;
	return (
		<div role="group" aria-labelledby={id} aria-describedby={`${id}-note`}>
			<h4 id={id} className={styles.mainTitle}>
				{t("Finish work in the main branch on the server")}
			</h4>
			<p id={`${id}-note`} className={app.muted}>
				{t("Agents start from the newest main branch of the origin server and push their work there. An issue moves on, and an accepted 3D model counts as saved, only once its commits are in that branch. Turn it on if a push to main is safe, for example does not release the project by itself.")}
			</p>
			<div className={styles.checks}>
				{projects.map(project => (
					<label key={project.id} className={styles.check} htmlFor={`${id}-${project.id}`}>
						<Checkbox
							id={`${id}-${project.id}`}
							checked={input.pushMain.includes(project.id)}
							disabled={Boolean(input.projectHelpers[project.id]?.length)}
							onCheckedChange={on =>
								onChange({
									pushMain: on
										? [...input.pushMain, project.id]
										: input.pushMain.filter(item => item !== project.id),
								})
							}
						/>
						<LabelMark color={project.color} icon={project.icon} />
						<span>
							{project.name}
							{input.projectHelpers[project.id]?.length ? (
								<span className={styles.checkNote}> {t("— always on for a shared project")}</span>
							) : null}
						</span>
					</label>
				))}
			</div>
		</div>
	);
}

/** How much agents run at once: rarely changed, so folded away with what is set shown under the title. */
function LimitSettings({
	input,
	several,
	saving,
	onChange,
}: {
	input: AutomationInput;
	/** There are several computers, and each counts its own runs. */
	several: boolean;
	saving: Saving;
	onChange: (part: Partial<AutomationInput>) => void;
}) {
	const id = useId();
	const [open, setOpen] = useState(false);
	const summary = [
		t("issues at once: {maxParallel}", {maxParallel: input.maxParallel}),
		t("slots for heavy programs: {part}", {part: input.heavyAuto ? t("by load") : input.maxHeavy}),
		t("heavy program up to {heavyMinutes} min", {heavyMinutes: input.heavyMinutes}),
		input.memoryGuard ? t("some memory kept free") : null,
		input.maxPerProject === null ? null : t("per project: {maxPerProject}", {maxPerProject: input.maxPerProject}),
		input.maxRunsPerDay === null
			? t("unlimited runs per day")
			: t("runs per day: {maxRunsPerDay}", {maxRunsPerDay: input.maxRunsPerDay}),
	].filter(Boolean);
	return (
		<Collapsible open={open} onOpenChange={setOpen}>
			<Group
				title={
					<CollapsibleTrigger className={styles.groupTrigger}>
						{t("Run limits")}
						<ChevronDownIcon aria-hidden="true" strokeWidth={1.5} />
					</CollapsibleTrigger>
				}
				note={`${summary.join(", ").replace(/^./, letter => letter.toUpperCase())}.${
					several ? t(" Each computer counts its own runs.") : ""
				}`}
				saving={saving}
				showSave={open}
			>
				<CollapsibleContent>
					<div className={styles.limits}>
						<div className={styles.fields}>
							<Field>
								<FieldLabel htmlFor={`${id}-parallel`}>{t("Issues at once")}</FieldLabel>
								<Input
									id={`${id}-parallel`}
									type="number"
									min={1}
									max={10}
									required
									value={input.maxParallel || ""}
									onChange={event => onChange({maxParallel: Number(event.target.value)})}
								/>
							</Field>
							<Field>
								<div className={styles.labelRow}>
									<FieldLabel htmlFor={`${id}-heavy`}>{t("Slots for heavy programs")}</FieldLabel>
									<HeavyHelp />
								</div>
								<Input
									id={`${id}-heavy`}
									type="number"
									min={1}
									max={4}
									required
									disabled={input.heavyAuto}
									placeholder={input.heavyAuto ? t("By load") : undefined}
									value={input.heavyAuto ? "" : input.maxHeavy || ""}
									onChange={event => onChange({maxHeavy: Number(event.target.value)})}
								/>
							</Field>
							<Field>
								<FieldLabel htmlFor={`${id}-minutes`}>{t("Heavy program time, min")}</FieldLabel>
								<Input
									id={`${id}-minutes`}
									type="number"
									min={1}
									max={240}
									required
									value={input.heavyMinutes || ""}
									onChange={event => onChange({heavyMinutes: Number(event.target.value)})}
								/>
							</Field>
						</div>
						<div>
							<label className={styles.check} htmlFor={`${id}-auto`}>
								<Checkbox
									id={`${id}-auto`}
									checked={input.heavyAuto}
									onCheckedChange={heavyAuto => onChange({heavyAuto})}
								/>
								{t("Adjust the slots to the computer load")}
							</label>
							{input.heavyAuto ? (
								<p className={app.muted}>
									{t("The app sets the number of slots by the processor and memory of the computer. If other programs use them or the graphics card for more than half a minute, there are fewer slots, but always at least one. Once the load has been low for two minutes, the slots come back. Programs that are already running do not stop.")}
								</p>
							) : null}
						</div>
						<div>
							<label className={styles.check} htmlFor={`${id}-memory`}>
								<Checkbox
									id={`${id}-memory`}
									checked={input.memoryGuard}
									onCheckedChange={memoryGuard => onChange({memoryGuard})}
								/>
								{t("Keep some memory free")}
							</label>
							{input.memoryGuard ? (
								<p className={app.muted}>
									{t("The app keeps an eighth of the computer’s memory free: while there is less, new runs and heavy programs wait. Those that are already running do not stop.")}
								</p>
							) : null}
						</div>
						<div className={styles.optional}>
							<Limit
								label={t("Issues per project, at most")}
								value={input.maxPerProject}
								max={10}
								initial={1}
								onChange={maxPerProject => onChange({maxPerProject})}
							/>
							<Limit
								label={t("Runs per day, at most")}
								value={input.maxRunsPerDay}
								max={500}
								initial={20}
								onChange={maxRunsPerDay => onChange({maxRunsPerDay})}
							/>
						</div>
					</div>
				</CollapsibleContent>
			</Group>
		</Collapsible>
	);
}

/** What a heavy program is, behind a question mark: opens on hover, a tap or the keyboard. */
function HeavyHelp() {
	return (
		<Popover>
			<PopoverTrigger
				openOnHover
				delay={150}
				className={styles.help}
				aria-label={t("What heavy programs are")}
			>
				<CircleHelpIcon aria-hidden="true" strokeWidth={1.5} />
			</PopoverTrigger>
			<PopoverContent side="top" align="start" className={styles.helpCard}>
				<PopoverHeader>
					<PopoverTitle>{t("Heavy programs")}</PopoverTitle>
				</PopoverHeader>
				<p>
					{t("Anything that loads the processor, memory or graphics card for minutes or longer: building a game or an app, exports, rendering, Blender, an engine without a window, long tests. The agent decides whether a program is heavy and runs it through the Domovoi queue.")}
				</p>
				<p>
					{t("This sets how many slots for them one computer has. A slot is about 4 cores and 6 GB of memory. An agent takes one or more: for example, one for Blender, two for the first full build in Unreal Engine. If there are not enough slots, the program and its agent wait.")}
				</p>
				<p>
					{t("An agent that waits for a slot still counts towards “Issues at once”. Only light issues, which need no such programs, start past those that wait, at most three at once.")}
				</p>
				<p>
					{t("When grooming the backlog, an agent decides whether an issue needs such programs. If the issue was not groomed, the agent checks this before it starts. It marks an issue that does not need them as light: such an issue never waits for a slot. If the issue turns out to be heavier, the agent returns it to the queue as a regular one.")}
				</p>
				<p>
					{t("An agent runs a measurement or an export of a whole game on its own: until it ends, no other heavy program starts, even if there is more than one slot. Domovoi stops a program that runs longer than the set time.")}
				</p>
			</PopoverContent>
		</Popover>
	);
}
