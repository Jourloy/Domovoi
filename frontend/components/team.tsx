"use client";

import {useSearchParams} from "next/navigation";
import {ChevronDownIcon, PlayIcon, PlusIcon, SquareIcon, Trash2Icon} from "lucide-react";
import {useEffect, useId, useState, type FormEvent, type ReactNode} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {card, main, sheet} from "@/components/cast/figures";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {Link} from "@/components/navigation";
import {api, errorText, type Automation, type Hand, type StageFile, type TeamRole, type RoleInput, type Roles, type Skill} from "@/lib/api";
import {commonReport, computersOf, workStatusOf} from "@/lib/automation";
import {rich, t} from "@/lib/language";
import {canDraw} from "@/lib/models";
import {
	givable,
	inputOfRole,
	issueQuality,
	issueRoute,
	modelQuality,
	modelRoute,
	onModels,
	passes,
	roleKey,
	roleName,
	skilled,
	teamOf,
	templateOf,
	templates,
	type ModelKind,
	type Quality,
	type Stop,
	type Template,
} from "@/lib/roles";
import {Acceptance} from "./acceptance";
import {AgentCards} from "./agent-cards";
import {Asks} from "./asks";
import {useAutomation} from "./automation";
import {Confirm} from "./confirm";
import {UserAvatar} from "./icons";
import {ModelSelect} from "./model-select";
import {Panel, Shelf} from "./settings-panel";
import {SkillIcon} from "./skill-icon";
import {StageFiles, useStageUploads} from "./stage";
import {useRoles} from "./use-roles";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import own from "./settings.module.css";
import styles from "./team.module.css";

/** The same limit is in the API. */
const MOST_HANDS = 6;

/** What is open over the page: a role of the team, a new one of a kind, or the choice of kinds. */
type Editing = {role: TeamRole} | {skill: Skill} | "templates" | null;

/** Who works in the workspace: its agents, their roles there or in one project, and what comes of an issue with them. */
export function TeamSettings() {
	const ws = useWorkspace();
	const params = useSearchParams();
	const asked = params.get("project");
	const [roles, load] = useRoles();
	const [state, reloadState] = useAutomation();
	/** The project whose roles are shown; "" is the whole workspace. */
	const [scope, setScope] = useState(asked && ws.projects.some(item => item.id === asked) ? asked : "");
	/** `undefined` until something is opened or closed here: then the address says what is open. */
	const [chosen, setEditing] = useState<Editing | undefined>();
	const automation = state?.automation;
	const {reload} = ws;
	// The app may have added agents since the workspace was read.
	const unknown = automation?.agents.some(agent => !ws.member(agent.id));
	useEffect(() => {
		if (unknown) reload().catch(() => undefined);
	}, [unknown, reload]);
	if (!roles || !state) return null;

	const projectId = scope || null;
	const team = teamOf(roles.roles, projectId);
	const linked = team.find(role => role.id === params.get("role"));
	const editing = chosen === undefined ? (linked ? {role: linked} : null) : chosen;
	const lead = skilled(team, "lead");
	const agents = ws.members.filter(member => member.kind === "app");
	const projects = [...ws.projects].sort((a, b) => a.name.localeCompare(b.name, "en"));
	const close = () => setEditing(null);

	if (!agents.length)
		return (
			<Panel title={t("No agents yet")}>
				<p className={app.muted}>
					{t("Domovoi is a plain issue tracker until you connect some: install the app on a computer and sign in there. It adds the agents it finds.")}
				</p>
				<div>
					<Button nativeButton={false} render={<Link href="/download" />}>{t("Download the app")}</Button>
				</div>
			</Panel>
		);
	return (
		<>
			<AgentCards state={state} team={teamOf(roles.roles, null)} onChange={reloadState} />
			{automation && !workStatusOf(automation) ? (
				<Panel urgent>
					<p>
						{rich("Agents have no status to take issues from. Bring back the usual order in <a>statuses</a>.", {
							a: text => <Link href={`/w/${ws.slug}/settings?tab=statuses`}>{text}</Link>,
						})}
					</p>
				</Panel>
			) : null}
			<Shelf
				title={t("Roles")}
				note={scope
					? t("Roles of the workspace work here too. Change one, and the project gets a version of its own.")
					: t("The lead writes issues up and gives them to roles. What no role fits, it does itself.")}
				action={projects.length ? (
					<NativeSelect
						size="sm"
						aria-label={t("Team of")}
						value={scope}
						onChange={event => {
							setScope(event.target.value);
							close();
						}}
					>
						<NativeSelectOption value="">{t("The whole workspace")}</NativeSelectOption>
						{projects.map(project => (
							<NativeSelectOption key={project.id} value={project.id}>
								{project.name}
								{roles.roles.some(role => role.projectId === project.id) ? t(" — has its own roles") : ""}
							</NativeSelectOption>
						))}
					</NativeSelect>
				) : null}
			>
				<ul className={styles.team} aria-label={t("Roles")}>
					{lead ? null : (
						<li>
							<button {...main} type="button" className={styles.card} aria-haspopup="dialog" onClick={() => setEditing({skill: "lead"})}>
								<span className={styles.faces}><SkillIcon skill="lead" size={28} /></span>
								<b>{t("Choose the lead")}</b>
								<small>{t("Without a lead agents take only issues given to them by name.")}</small>
							</button>
						</li>
					)}
					{team.map(role => (
						<li key={role.id}>
							<RoleCard role={role} scope={projectId} onClick={() => setEditing({role})} />
						</li>
					))}
					{lead ? (
						<li>
							<button {...card} type="button" className={styles.card} aria-haspopup="dialog" onClick={() => setEditing("templates")}>
								<span className={styles.faces}><PlusIcon aria-hidden="true" size={28} strokeWidth={1.5} /></span>
								<b>{t("Add role")}</b>
								<small>{t("From a template or your own")}</small>
							</button>
						</li>
					) : null}
				</ul>
			</Shelf>
			{lead ? <Scheme team={team} automation={automation ?? null} onAdd={skill => setEditing({skill})} onRole={role => setEditing({role})} /> : null}
			{lead && roles.askStandards && givable(team).length ? (
				<Panel>
					<Collapsible>
						<CollapsibleTrigger className={styles.fold}>
							<h3 className={app.h3}>{t("Who may ask whom")}</h3>
							<ChevronDownIcon aria-hidden="true" strokeWidth={1.5} />
						</CollapsibleTrigger>
						<CollapsibleContent className={styles.folded}>
							<Asks team={team} standards={roles.askStandards} projectId={projectId} onSaved={load} />
						</CollapsibleContent>
					</Collapsible>
				</Panel>
			) : null}
			{editing ? (
				<Dialog open onOpenChange={next => (next ? null : close())}>
					<DialogContent closeLabel={t("Close")} className={app.createDialog}>
						{editing === "templates" ? (
							<Templates team={team} onChoose={skill => setEditing({skill})} />
						) : (
							<RoleEditor
								key={"role" in editing ? editing.role.id : editing.skill}
								role={"role" in editing ? editing.role : null}
								skill={"role" in editing ? editing.role.skill : editing.skill}
								projectId={projectId}
								team={team}
								standards={roles.standards}
								modelsOf={agentId => commonReport(computersOf(state), agentId)?.models ?? []}
								onSaved={async () => {
									await load();
									close();
								}}
								onClose={close}
							/>
						)}
					</DialogContent>
				</Dialog>
			) : null}
		</>
	);
}

function RoleCard({role, scope, onClick}: {role: TeamRole; scope: string | null; onClick: () => void}) {
	const ws = useWorkspace();
	const names = [...new Set(role.hands.map(hand => ws.member(hand.agentId)?.name ?? t("disconnected agent")))].join(", ");
	return (
		<button
			{...(role.skill === "lead" ? main : card)}
			type="button"
			className={styles.card}
			data-off={role.enabled ? undefined : ""}
			aria-haspopup="dialog"
			onClick={onClick}
		>
			<span className={styles.badge}><SkillIcon skill={role.skill} /></span>
			<Faces agents={role.hands.map(hand => hand.agentId)} />
			<b>{roleName(role)}</b>
			<small>
				{!role.hands.length
					? t("No agent, so nobody takes its work")
					: role.hands.length > 1
						? t("{n} agent: {names}|{n} agents: {names}", {n: role.hands.length, names})
						: names}
			</small>
			{scope && (role.projectId || role.skill !== "lead") ? (
				<Badge variant="outline">{!role.projectId ? t("From the workspace") : role.baseId ? t("Changed here") : t("Only here")}</Badge>
			) : null}
			{role.enabled ? null : <Badge variant="outline">{t("Off")}</Badge>}
		</button>
	);
}

/** The agents of a step or a role, the first three. */
function Faces({agents, size = "lg"}: {agents: string[]; size?: "sm" | "lg"}) {
	const ws = useWorkspace();
	return (
		<span className={styles.faces} data-size={size}>
			{agents.length ? (
				agents.slice(0, 3).map((agent, index) => <UserAvatar key={`${agent}-${index}`} user={ws.member(agent) ?? null} size={size} />)
			) : (
				<UserAvatar user={null} size={size} />
			)}
		</span>
	);
}

function Templates({team, onChoose}: {team: TeamRole[]; onChoose: (skill: Skill) => void}) {
	return (
		<>
			<DialogHeader>
				<DialogTitle>{t("Role templates")}</DialogTitle>
				<DialogDescription>{t("Add roles for what needs a skill of its own.")}</DialogDescription>
			</DialogHeader>
			<ul className={styles.templates}>
				{templates.map(item => (
					<li key={item.skill}>
						<button type="button" className={styles.template} onClick={() => onChoose(item.skill)}>
							<SkillIcon skill={item.skill} size={24} />
							<b>{item.name}</b>
							<small>
								{item.about}
								{item.skill !== "custom" && team.some(role => role.skill === item.skill) ? ` · ${t("already in the team")}` : ""}
							</small>
						</button>
					</li>
				))}
			</ul>
		</>
	);
}

function RoleEditor({
	role,
	skill,
	projectId,
	team,
	standards,
	modelsOf,
	onSaved,
	onClose,
}: {
	/** null for a new one. */
	role: TeamRole | null;
	skill: Skill;
	projectId: string | null;
	team: TeamRole[];
	standards: Roles["standards"];
	modelsOf: (agentId: string) => string[];
	onSaved: () => Promise<void>;
	onClose: () => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const lead = skill === "lead";
	const template = templateOf(skill);
	const agents = ws.members.filter(member => member.kind === "app");
	const able = (agentId: string) => skill !== "artist" || agents.some(agent => agent.id === agentId && canDraw(agent));
	const first = agents.find(agent => able(agent.id)) ?? null;
	const [draft, setDraft] = useState<RoleInput>(() =>
		role
			? {...inputOfRole(role), files: []}
			: {
					name: lead ? "Lead" : skill === "custom" ? "" : template!.name,
					summary: template?.summary ?? "",
					craft: null,
					instructions: "",
					enabled: true,
					hands: first ? [{agentId: first.id, model: ""}] : [],
					autoAccept: null,
					files: [],
				}
	);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [removing, setRemoving] = useState(false);
	/** A role of the workspace seen from a project: saving makes the project's version of it. */
	const inherited = Boolean(role && projectId && !role.projectId);
	const [files, setFiles] = useState<StageFile[]>(() => (inherited ? [] : (role?.files ?? [])));
	const {uploads, attach} = useStageUploads(null, (_, file) => setFiles(old => [...old, file]));
	/** What is typed as a threshold is not one yet. */
	const [unclear, setUnclear] = useState(false);
	const standard = standards[skill] ?? "";
	const change = (part: Partial<RoleInput>) => setDraft(old => ({...old, ...part}));
	const setHand = (index: number, hand: Hand | null) =>
		change({hands: hand ? draft.hands.map((item, i) => (i === index ? hand : item)) : draft.hands.filter((_, i) => i !== index)});

	const run = async (work: () => Promise<unknown>, done: string) => {
		setBusy(true);
		setError(null);
		try {
			await work();
			await onSaved();
			toast.add({title: done});
		} catch (cause) {
			setError(errorText(cause, t("Could not save the role. Try again.")));
			setBusy(false);
		}
	};
	const submit = (event: FormEvent) => {
		event.preventDefault();
		const input = {...draft, files: files.map(file => file.id), craft: draft.craft?.trim() === standard.trim() ? null : draft.craft};
		// Whom it may ask is set apart from this form and may have changed since it was opened.
		if (!inherited) delete input.asks;
		void run(
			() =>
				role && !inherited
					? api.saveRole(ws.slug, role.id, input)
					: api.createRole(ws.slug, {...input, projectId, ...(role ? {baseId: role.id} : {skill})}),
			role ? t("Role saved") : t("Role added")
		);
	};
	const removal: {button: string; title: string; about: string} = role?.baseId
		? {button: t("Take the one of the workspace"), title: t("Take the role of the workspace?"), about: t("What was changed for this project goes away.")}
		: lead
			? {button: t("Work without a lead"), title: t("Work without a lead?"), about: t("Nobody writes issues up or takes the ones without an agent. Agents do only what is given to them by name.")}
			: {button: t("Delete role"), title: t("Delete “{name}”?", {name: role ? roleName(role) : ""}), about: t("Its issues go to the lead.")};

	return (
		<form className={own.dialogForm} onSubmit={submit}>
			<DialogHeader>
				<DialogTitle className={styles.panelTitle}>
					<SkillIcon skill={skill} size={24} />
					{role ? roleName(role) : (template?.name ?? t("Lead agent"))}
				</DialogTitle>
			</DialogHeader>
			<div className={styles.fields}>
				{lead ? null : (
					<Field>
						<FieldLabel htmlFor={`${id}-name`}>{t("Name##of a thing")}</FieldLabel>
						<Input id={`${id}-name`} value={draft.name} maxLength={40} required autoFocus={!role} onChange={event => change({name: event.target.value})} />
					</Field>
				)}
				{lead || skill === "checker" ? null : (
					<Field>
						<FieldLabel htmlFor={`${id}-summary`}>{t("When to give it work")}</FieldLabel>
						<Textarea id={`${id}-summary`} rows={2} value={draft.summary} maxLength={500} onChange={event => change({summary: event.target.value})} />
						<FieldDescription>{t("The lead chooses by these words.")}</FieldDescription>
					</Field>
				)}
				<fieldset className={styles.hands}>
					<legend>{lead ? t("Who leads") : t("Who does the work")}</legend>
					{draft.hands.map((hand, index) => (
						<div key={index} className={styles.hand}>
							<UserAvatar user={ws.member(hand.agentId) ?? null} size="sm" />
							<NativeSelect
								aria-label={t("Agent {n}", {n: index + 1})}
								value={hand.agentId}
								onChange={event => setHand(index, {agentId: event.target.value, model: ""})}
							>
								{agents.map(agent => (
									<NativeSelectOption key={agent.id} value={agent.id} disabled={!able(agent.id)}>
										{agent.name}
										{able(agent.id) ? "" : t(" (cannot draw)")}
									</NativeSelectOption>
								))}
							</NativeSelect>
							<ModelSelect
								models={modelsOf(hand.agentId)}
								name={t("Agent {n}", {n: index + 1})}
								value={hand.model}
								onChange={model => setHand(index, {...hand, model})}
							/>
							{lead ? null : (
								<Button type="button" variant="ghost" size="icon-sm" aria-label={t("Remove agent {n}", {n: index + 1})} onClick={() => setHand(index, null)}>
									<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
								</Button>
							)}
						</div>
					))}
					{!lead && first && draft.hands.length < MOST_HANDS ? (
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => change({hands: [...draft.hands, {agentId: draft.hands.at(-1)?.agentId ?? first.id, model: ""}]})}
						>
							<PlusIcon aria-hidden="true" strokeWidth={1.5} />
							{draft.hands.length ? t("One more agent") : t("Add an agent")}
						</Button>
					) : null}
					<FieldDescription>
						{skill === "artist" && !first
							? t("Only Codex and Antigravity (Gemini) can draw. Connect one of them in the settings.")
							: lead
								? t("Writes issues up, gives them to roles and does the ones no role fits.")
								: t("Several agents take turns, work side by side and stand in for each other. The same agent can be added more than once.")}
					</FieldDescription>
				</fieldset>
				<Field>
					<FieldLabel htmlFor={`${id}-instructions`}>{t("Your instructions")}</FieldLabel>
					<Textarea
						id={`${id}-instructions`}
						rows={4}
						maxLength={10_000}
						value={draft.instructions}
						placeholder={template?.hint ?? t("For example: ask me before you split an issue")}
						onChange={event => change({instructions: event.target.value})}
					/>
				</Field>
				{passes.includes(skill) ? (
					<Acceptance
						skill={skill}
						checked={Boolean(skilled(team, "checker"))}
						value={draft.autoAccept}
						onChange={autoAccept => {
							setUnclear(autoAccept === undefined);
							if (autoAccept !== undefined) change({autoAccept});
						}}
					/>
				) : null}
				{onModels.includes(skill) ? (
					<div className={styles.hands} role="group" aria-labelledby={`${id}-files`}>
						<b id={`${id}-files`} className={styles.legend}>{t("Files it works by")}</b>
						<StageFiles files={files} uploads={uploads} onChange={setFiles} onAttach={list => list.forEach(file => void attach("role", file))} />
						<FieldDescription>
							{inherited || role?.baseId
								? t("An art guide, examples, a template. The role gets them with every 3D model, together with the files of the workspace role.")
								: t("An art guide, examples, a template. The role gets them with every 3D model.")}
						</FieldDescription>
					</div>
				) : null}
			</div>
			<Collapsible>
				<CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" />}>
					{draft.craft === null ? t("How it works: the standard text") : t("How it works: your own text")}
					<ChevronDownIcon aria-hidden="true" strokeWidth={1.5} />
				</CollapsibleTrigger>
				<CollapsibleContent className={styles.craft}>
					<Textarea
						aria-label={t("How the role works")}
						rows={10}
						maxLength={10_000}
						value={draft.craft ?? standard}
						onChange={event => change({craft: event.target.value})}
					/>
					<p className={app.muted}>
						{t("Every agent of the role is told this before its task. The standard text gets better with updates of Domovoi until you edit it.")}
					</p>
					{draft.craft === null ? null : (
						<Button type="button" variant="outline" size="sm" onClick={() => change({craft: null})}>
							{t("Bring back the standard text")}
						</Button>
					)}
				</CollapsibleContent>
			</Collapsible>
			{lead || !role ? null : (
				<label className={styles.check} htmlFor={`${id}-on`}>
					<Checkbox id={`${id}-on`} checked={draft.enabled} onCheckedChange={enabled => change({enabled})} />
					{projectId ? t("Works in this project") : t("The role is on")}
				</label>
			)}
			{error ? <FieldError>{error}</FieldError> : null}
			<DialogFooter className={styles.actions}>
				{role && !inherited ? (
					<Button type="button" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
						{removal.button}
					</Button>
				) : null}
				<Button type="button" variant="outline" disabled={busy} onClick={onClose}>
					{t("Cancel")}
				</Button>
				<Button type="submit" disabled={busy || unclear || uploads.length > 0 || !draft.name.trim() || (lead && !draft.hands.length)} aria-busy={busy || undefined}>
					{uploads.length ? t("Uploading files") : inherited ? t("Save for this project") : role ? t("Save") : t("Add")}
				</Button>
			</DialogFooter>
			<Confirm
				open={removing}
				onOpenChange={setRemoving}
				title={removal.title}
				description={removal.about}
				action={removal.button}
				onConfirm={() => void run(() => api.deleteRole(ws.slug, role!.id), t("Saved"))}
			/>
		</form>
	);
}

/** How long each step is lit while the way is shown, long enough to read what happens there. */
const STEP_MS = 1600;

/** Every kind of work has a way of its own through the same team. */
const ways: {value: "issue" | ModelKind; name: string}[] = [
	{value: "issue", get name() { return t("Issue"); }},
	{value: "reference", get name() { return t("Reference"); }},
	{value: "model", get name() { return t("3D model"); }},
	{value: "set", get name() { return t("Asset set"); }},
	{value: "animation", get name() { return t("Animation"); }},
];

/** The way work takes through the team, step by step, and how good the result is going to be. */
function Scheme({
	team,
	automation,
	onAdd,
	onRole,
}: {
	team: TeamRole[];
	/** null without the app. */
	automation: Automation | null;
	onAdd: (skill: Skill) => void;
	onRole: (role: TeamRole) => void;
}) {
	const [way, setWay] = useState<"issue" | ModelKind>("issue");
	const [chosenKey, setChosen] = useState("");
	const roles = givable(team);
	const chosen = roles.find(role => roleKey(role) === chosenKey) ?? null;
	const stops = way !== "issue" ? modelRoute(team, way) : automation ? issueRoute(team, automation.path, chosen) : null;

	return (
		<Shelf
			title={t("How work goes")}
			action={
				<div className={styles.ways}>
					<NativeSelect size="sm" aria-label={t("What is made")} value={way} onChange={event => setWay(event.target.value as typeof way)}>
						{ways.map(item => (
							<NativeSelectOption key={item.value} value={item.value}>{item.name}</NativeSelectOption>
						))}
					</NativeSelect>
					{way === "issue" && roles.length ? (
						<NativeSelect size="sm" aria-label={t("When it is for")} value={chosen ? chosenKey : ""} onChange={event => setChosen(event.target.value)}>
							<NativeSelectOption value="">{t("for no role")}</NativeSelectOption>
							{roles.map(role => (
								<NativeSelectOption key={role.id} value={roleKey(role)}>{roleName(role)}</NativeSelectOption>
							))}
						</NativeSelect>
					) : null}
				</div>
			}
		>
			{stops ? (
				<>
					<Flow key={`${way} ${stops.map(stop => stop.key).join()}`} stops={stops} onAdd={onAdd} onRole={onRole} />
					<Verdict quality={way === "issue" ? issueQuality(team) : modelQuality(team, way)} onAdd={onAdd} />
				</>
			) : (
				<Panel>
					<p className={app.muted}>{t("The way of an issue appears here once the Domovoi app is connected.")}</p>
				</Panel>
			)}
		</Shelf>
	);
}

/** What to expect of the team in one look, and the role that would help most. */
function Verdict({quality, onAdd}: {quality: Quality; onAdd: (skill: Template["skill"]) => void}) {
	const {level, title, about, lacks} = quality;
	return (
		<div {...sheet} className={styles.verdict}>
			<span className={styles.meter} role="img" aria-label={t("{level} out of 3", {level})}>
				{[1, 2, 3].map(step => <i key={step} data-on={step <= level ? "" : undefined} />)}
			</span>
			<p>
				<b>{title}.</b> {about}
			</p>
			{lacks ? (
				<Button type="button" variant="outline" size="sm" onClick={() => onAdd(lacks)}>
					<PlusIcon aria-hidden="true" strokeWidth={1.5} />
					{templateOf(lacks)!.name}
				</Button>
			) : null}
		</div>
	);
}

/** Steps side by side; the chosen one is explained below, and the whole way can be played. */
function Flow({stops, onAdd, onRole}: {stops: Stop[]; onAdd: (skill: Skill) => void; onRole: (role: TeamRole) => void}) {
	const [selected, setSelected] = useState(0);
	const [playing, setPlaying] = useState(false);
	const real = stops.flatMap((stop, index) => (stop.who === "slot" ? [] : [index]));
	useEffect(() => {
		if (!playing) return;
		const timer = setTimeout(() => {
			const next = real.find(index => index > selected);
			if (next === undefined) setPlaying(false);
			else setSelected(next);
		}, STEP_MS);
		return () => clearTimeout(timer);
	}, [playing, selected, real]);
	const shown = stops[selected] ?? stops[0];

	return (
		<>
			<ol className={styles.flow}>
				{stops.map((stop, index) => (
					<li key={stop.key} className={styles.stop} data-who={stop.who}>
						<button
							{...atmosphereCastProps(index === selected ? "foil" : stop.who === "you" ? "ink" : "paper", {
								group: stop.who === "slot" ? undefined : "way",
								radius: 12,
								hover: stop.who === "slot" ? "foil" : undefined,
							})}
							type="button"
							className={styles.node}
							aria-pressed={stop.who === "slot" ? undefined : index === selected}
							onClick={() => {
								if (stop.who === "slot") return onAdd(stop.skill!);
								setPlaying(false);
								setSelected(index);
							}}
						>
							{stop.who === "slot" ? <PlusIcon aria-hidden="true" strokeWidth={1.5} /> : <NodeFaces stop={stop} />}
							<b>{stop.name}</b>
							<span>{stop.label}</span>
						</button>
					</li>
				))}
			</ol>
			<div {...sheet} className={styles.inspector} aria-live={playing ? "off" : "polite"}>
				<div className={styles.inspectorHead}>
					<h4>{shown.name}: {shown.label}</h4>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => {
							if (!playing) setSelected(real[0]);
							setPlaying(!playing);
						}}
					>
						{playing ? <SquareIcon aria-hidden="true" strokeWidth={1.5} /> : <PlayIcon aria-hidden="true" strokeWidth={1.5} />}
						{playing ? t("Stop") : t("Show step by step")}
					</Button>
				</div>
				<p>{shown.about}</p>
				<dl className={styles.passes}>
					<Pass title={t("Gets")}>{shown.gets}</Pass>
					<Pass title={t("Gives")}>{shown.gives}</Pass>
					{shown.told.length ? (
						<Pass title={t("What the agent is told")}>
							<span className={styles.told}>
								{shown.told.map(part => <span key={part.text} data-own={part.own ? "" : undefined}>{part.text}</span>)}
							</span>
						</Pass>
					) : null}
				</dl>
				{shown.role ? (
					<Button type="button" variant="ghost" size="sm" className={styles.toRole} onClick={() => onRole(shown.role!)}>
						{shown.who === "you" ? t("Choose who accepts it") : t("Set up “{name}”", {name: roleName(shown.role)})}
					</Button>
				) : null}
			</div>
		</>
	);
}

function NodeFaces({stop}: {stop: Stop}) {
	const ws = useWorkspace();
	return stop.who === "you" ? (
		<span className={styles.faces}><UserAvatar user={ws.viewer} size="lg" /></span>
	) : (
		<Faces agents={stop.faces} />
	);
}

function Pass({title, children}: {title: string; children: ReactNode}) {
	return (
		<div>
			<dt>{title}</dt>
			<dd>{children}</dd>
		</div>
	);
}
