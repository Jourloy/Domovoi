"use client";

import {SlidersHorizontalIcon} from "lucide-react";
import {useId, useState, type FormEvent, type ReactNode} from "react";
import {atmosphereDropProps} from "@jourloy/00/components";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/ui/select";
import {Switch} from "@jourloy/00/ui/switch";
import {Link} from "@/components/navigation";
import type {AutomationInput, Computer, TeamRole, User} from "@/lib/api";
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
	type AutomationState,
} from "@/lib/automation";
import {rich, t} from "@/lib/language";
import {roleName} from "@/lib/roles";
import {useAgentSettings} from "./automation";
import {UserAvatar} from "./icons";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import own from "./settings.module.css";

type AgentInput = AutomationInput["agents"][number];

/** The agents of the workspace: who picks up issues, and what each works with. */
export function AgentCards({state, team, onChange}: {state: AutomationState; team: TeamRole[]; onChange: () => Promise<void>}) {
	const ws = useWorkspace();
	const {save, busy} = useAgentSettings(state.automation, onChange);
	const input = state.automation ? inputOf(state.automation) : null;
	const agents = (input?.agents ?? []).flatMap(agent => {
		const user = ws.member(agent.id);
		return user ? [{agent, user}] : [];
	}).sort((a, b) => a.user.name.localeCompare(b.user.name, "en"));
	if (!input || !agents.length) return null;
	return (
		<ul className={own.cards} aria-label={t("Agents")}>
			{agents.map(({agent, user}) => (
				<AgentCard
					key={agent.id}
					user={user}
					others={agents.filter(other => other.user !== user).map(other => other.user)}
					agent={agent}
					roles={team.filter(role => role.enabled && role.hands.some(hand => hand.agentId === agent.id)).map(roleName)}
					computers={computersOf(state)}
					busy={busy}
					onSave={part => save({agents: input.agents.map(item => (item.id === agent.id ? {...item, ...part} : item))})}
				/>
			))}
		</ul>
	);
}

function AgentCard({
	user,
	others,
	agent,
	roles,
	computers,
	busy,
	onSave,
}: {
	user: User;
	/** The other agents of the workspace. */
	others: User[];
	agent: AgentInput;
	/** Its roles in the team of the workspace. */
	roles: string[];
	computers: Computer[];
	busy: boolean;
	onSave: (part: Partial<AgentInput>) => Promise<boolean>;
}) {
	const ws = useWorkspace();
	const id = useId();
	const [open, setOpen] = useState(false);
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
	const works = running.length > 0;
	const effort = agent.effort || report?.defaultEffort;
	const mode = agent.mode || report?.modes[0];
	const facts = [agent.model || report?.defaultModel || t("Default model"), effort ? effortName(effort) : "", mode ? modeName(mode) : ""].filter(Boolean);

	return (
		<li {...atmosphereDropProps(works ? "green" : "sheet")} className={`${own.card} ${own.swell}`} aria-labelledby={`${id}-name`}>
			<div className={own.cardHead}>
				<UserAvatar user={user} size="lg" />
				<h4 id={`${id}-name`}>{user.name}</h4>
				<Badge variant={works || (agent.enabled && !trouble && !limited) ? "success" : agent.enabled ? "warning" : "outline"}>
					{works ? t("Working") : !agent.enabled ? t("Off") : trouble ? t("Unavailable") : limited ? t("Limit") : t("Ready")}
				</Badge>
			</div>
			<label className={own.switch} htmlFor={`${id}-enabled`}>
				<Switch id={`${id}-enabled`} checked={agent.enabled} disabled={busy} onCheckedChange={enabled => void onSave({enabled})} />
				{t("Picks up issues")}
			</label>
			{works ? (
				<p>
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
				<p key={computer.id} className={own.quiet}>
					{computers.length > 1 ? `${computer.name}: ` : ""}
					{text}
				</p>
			))}
			{agent.enabled ? (
				<>
					{limits.map(({computer, limit}) => (
						<p key={computer.id} className={own.quiet}>
							{computers.length > 1 ? t("{name}: subscription limit reached, the agent {backText}.", {name: computer.name, backText: backText(limit)}) : t("Subscription limit reached, the agent {backText}.", {backText: backText(limit)})}
						</p>
					))}
					<p className={own.quiet}>
						{roles.length ? t("In the team: {roles}.", {roles: roles.join(", ")}) : t("Takes only the issues moved to its status.")}
					</p>
					{isUnchecked(agent.mode) ? (
						<p>{rich("<b>No checks.</b> The agent can run any command on the computer without asking anyone.", {b: text => <strong>{text}</strong>})}</p>
					) : null}
				</>
			) : null}
			<div className={own.cardActions}>
				<Button variant="outline" size="sm" aria-label={t("Settings of {name}", {name: user.name})} onClick={() => setOpen(true)}>
					<SlidersHorizontalIcon aria-hidden="true" strokeWidth={1.5} data-icon="inline-start" />
					{facts.join(" · ")}
				</Button>
			</div>
			{open ? (
				<AgentDialog user={user} others={others} agent={agent} report={report} busy={busy} onSave={onSave} onClose={() => setOpen(false)} />
			) : null}
		</li>
	);
}

/** What an agent works with. */
function AgentDialog({
	user,
	others,
	agent: saved,
	report,
	busy,
	onSave,
	onClose,
}: {
	user: User;
	others: User[];
	agent: AgentInput;
	report: ReturnType<typeof commonReport>;
	busy: boolean;
	onSave: (part: Partial<AgentInput>) => Promise<boolean>;
	onClose: () => void;
}) {
	const [draft, setDraft] = useState<Partial<AgentInput>>({});
	const agent = {...saved, ...draft};
	const change = (part: Partial<AgentInput>) => setDraft(old => ({...old, ...part}));
	const defaultMode = report?.modes[0];
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (await onSave(draft)) onClose();
	};
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<form className={own.dialogForm} onSubmit={event => void submit(event)}>
					<DialogHeader>
						<DialogTitle>{user.name}</DialogTitle>
						<DialogDescription>{t("What the agent works with in every project. A role may name a model of its own.")}</DialogDescription>
					</DialogHeader>
					<Choice
						label={t("Model")}
						value={agent.model}
						options={(report?.models ?? []).map(model => ({value: model, label: model}))}
						none={report?.defaultModel ? t("Default: {defaultModel}", {defaultModel: report.defaultModel}) : t("Default")}
						onChange={model => change({model: model ?? ""})}
					/>
					{report?.efforts.length || agent.effort ? (
						<Choice
							label={t("Reasoning")}
							value={agent.effort}
							options={(report?.efforts ?? []).map(effort => ({value: effort, label: effortName(effort)}))}
							none={report?.defaultEffort ? t("Default: {effortName}", {effortName: effortName(report.defaultEffort)}) : t("Default")}
							onChange={effort => change({effort: effort ?? ""})}
						/>
					) : null}
					<Choice
						label={t("Permission mode")}
						value={agent.mode}
						options={(report?.modes ?? []).map(mode => ({value: mode, label: modeName(mode)}))}
						none={defaultMode ? t("Default: {modeName}", {modeName: modeName(defaultMode)}) : t("Default")}
						note={isUnchecked(agent.mode) ? (
							<p className={app.muted}>
								{rich("<b>No checks.</b> The agent can run any command on the computer without asking anyone.", {b: text => <strong>{text}</strong>})}
							</p>
						) : null}
						onChange={mode => change({mode: mode ?? ""})}
					/>
					{others.length ? (
						<Choice
							label={t("When the limit is reached, issues go to")}
							value={agent.fallbackId}
							options={others.map(other => ({value: other.id, label: other.name}))}
							none={t("No one, issues wait")}
							onChange={fallbackId => change({fallbackId})}
						/>
					) : null}
					<DialogFooter>
						<Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("Cancel")}</Button>
						<Button type="submit" disabled={busy} aria-busy={busy || undefined}>{t("Save")}</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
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
