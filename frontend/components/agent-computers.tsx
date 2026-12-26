"use client";

import {CircleHelpIcon} from "lucide-react";
import {useId, useState, type FormEvent} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {
	Popover,
	PopoverContent,
	PopoverHeader,
	PopoverTitle,
	PopoverTrigger,
} from "@jourloy/00/ui/popover";
import type {Automation, AutomationInput, Computer} from "@/lib/api";
import {backText, computersOf, computerTrouble, inputOf, limitOf} from "@/lib/automation";
import {t} from "@/lib/language";
import {PauseList} from "./agent-pauses";
import {ComputerState, useAgentSettings, useAutomation} from "./automation";
import {Devices} from "./devices";
import {Panel} from "./settings-panel";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import pauses from "./agent-pauses.module.css";
import styles from "./automation.module.css";
import own from "./settings.module.css";

/** Where agents run: the state of all computers, each of them, and how much they take on. */
export function ComputersSettings() {
	const [state, load] = useAutomation();
	const {save, busy} = useAgentSettings(state?.automation, load);
	if (!state) return null;
	const {automation} = state;
	const computers = computersOf(state);
	return (
		<>
			<Panel>
				<ComputerState automation={automation} computers={computers} onChange={load} />
				<LimitList automation={automation} computers={computers} />
				{automation ? <PauseList pauses={automation.pauses ?? []} onChange={load} /> : null}
			</Panel>
			{automation ? (
				<RunLimits input={inputOf(automation)} several={computers.length > 1} busy={busy} onSave={save} />
			) : null}
			{computers.length ? <Devices computers={computers} onChange={load} /> : null}
		</>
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

/** How much agents run at once. Rarely changed, so the page shows only what is set. */
function RunLimits({
	input,
	several,
	busy,
	onSave,
}: {
	input: AutomationInput;
	/** There are several computers, and each counts its own runs. */
	several: boolean;
	busy: boolean;
	onSave: (change: Partial<AutomationInput>) => Promise<boolean>;
}) {
	const [open, setOpen] = useState(false);
	const facts = [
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
		<Panel
			title={t("Run limits")}
			note={`${facts.join(", ").replace(/^./, letter => letter.toUpperCase())}.${several ? t(" Each computer counts its own runs.") : ""}`}
			action={<Button variant="outline" size="sm" onClick={() => setOpen(true)}>{t("Change")}</Button>}
		>
			{open ? <LimitsDialog input={input} busy={busy} onSave={onSave} onClose={() => setOpen(false)} /> : null}
		</Panel>
	);
}

function LimitsDialog({
	input: saved,
	busy,
	onSave,
	onClose,
}: {
	input: AutomationInput;
	busy: boolean;
	onSave: (change: Partial<AutomationInput>) => Promise<boolean>;
	onClose: () => void;
}) {
	const id = useId();
	/** Only what has been changed here. */
	const [draft, setDraft] = useState<Partial<AutomationInput>>({});
	const input = {...saved, ...draft};
	const onChange = (part: Partial<AutomationInput>) => setDraft(old => ({...old, ...part}));
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (await onSave(draft)) onClose();
	};
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<form className={own.dialogForm} onSubmit={event => void submit(event)}>
					<DialogHeader>
						<DialogTitle>{t("Run limits")}</DialogTitle>
						<DialogDescription>{t("How much one computer takes on at once.")}</DialogDescription>
					</DialogHeader>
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
					<DialogFooter>
						<Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("Cancel")}</Button>
						<Button type="submit" disabled={busy} aria-busy={busy || undefined}>{t("Save")}</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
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
