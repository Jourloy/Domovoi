"use client";

import {ArrowRightIcon, PencilIcon, PlusIcon, Trash2Icon} from "lucide-react";
import {useEffect, useId, useState, type ReactNode} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/ui/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@jourloy/00/ui/dialog";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {ToggleGroup, ToggleGroupItem} from "@jourloy/00/ui/toggle-group";
import {api, type PathStep, type ReviewRule, type Status, type StepKind, type StepWho, type User} from "@/lib/api";
import {startedStep} from "@/lib/format";
import {scoreText} from "@/lib/issues";
import {t} from "@/lib/language";
import {StatusIcon, UserAvatar} from "./icons";
import {SkillIcon} from "./skill-icon";
import {useWorkspace} from "./workspace";
import styles from "./task-path.module.css";

export type PathAgent = {id: string; user: User; enabled: boolean};

const KINDS: {value: StepKind; label: string; hint: string}[] = [
	{
		value: "work",
		get label() { return t("Work"); },
		get hint() { return t("The agent does the issue by the project rules from CLAUDE.md or AGENTS.md: it writes code, checks it, merges the changes, and moves the issue on."); },
	},
	{
		value: "groom",
		get label() { return t("Grooming"); },
		get hint() { return t("The agent completes the description and the way to check the result. If no questions are left, it marks whether the issue is light and moves it on; otherwise it asks them in a comment. It does not touch the code."); },
	},
	{
		value: "council",
		get label() { return t("Council"); },
		get hint() { return t("The participants leave their opinions in comments one by one, then one agent sums up, adds the decision to the description, and moves the issue."); },
	},
	{
		value: "review",
		get label() { return t("Evaluation"); },
		get hint() { return t("The agent picks 3 to 8 criteria and scores each one separately. It sends work below the threshold back; without a threshold it only writes a report."); },
	},
];
export const kindName = (kind: StepKind) => KINDS.find(item => item.value === kind)?.label ?? kind;

/** Whom of the team a step of each kind may be for. */
const TEAM: Record<StepKind, StepWho[]> = {groom: ["lead"], work: ["performer", "lead"], council: ["lead"], review: ["checker", "lead"]};
const whoNames: Record<StepWho, string> = {
	get lead() { return t("Lead agent"); },
	get performer() { return t("Whoever the issue is for"); },
	get checker() { return t("Checker"); },
};

const RULES: {value: ReviewRule; label: string}[] = [
	{value: "average", get label() { return t("Average score"); }},
	{value: "minimum", get label() { return t("Every score"); }},
];

/** When work passes the bar `bar`, in the words of the rule. */
const passes = (rule: ReviewRule, bar: string) =>
	rule === "minimum" ? t("every score is at least {bar}", {bar}) : t("average score is at least {bar}", {bar});
const fails = (rule: ReviewRule, bar: string) =>
	rule === "minimum" ? t("any score is below {bar}", {bar}) : t("average score is below {bar}", {bar});

/** Agents take nothing from a finished or canceled status: there the path ends. */
const isEnd = (status: Status) => status.type === "completed" || status.type === "canceled";

function StatusChip({id}: {id: string | null}) {
	const ws = useWorkspace();
	const status = id ? ws.status(id) : undefined;
	if (!status) return <span className={styles.chip}>{t("deleted status")}</span>;
	return (
		<span className={styles.chip}>
			<StatusIcon type={status.type} step={startedStep(status, ws.statuses)} />
			{status.name}
		</span>
	);
}

function Who({step}: {step: PathStep}) {
	const ws = useWorkspace();
	const user = (step.agentId && ws.member(step.agentId)) || null;
	const name = user?.name ?? t("disconnected agent");
	return (
		<span className={styles.who}>
			{step.who === "performer" ? <SkillIcon skill="custom" size={16} /> : <UserAvatar user={user} size="sm" />}
			{!step.who ? name : step.who === "performer" || !user ? whoNames[step.who] : `${whoNames[step.who]} · ${name}`}
		</span>
	);
}

/** What happens to an issue in the step, in one or two lines. */
function StepSummary({step, agents}: {step: PathStep; agents: PathAgent[]}) {
	const ws = useWorkspace();
	const off = [...(step.who ? [] : [step.agentId]), ...step.memberIds].some(
		id => !agents.find(agent => agent.id === id)?.enabled
	);
	/** The team has nobody for the step. */
	const nobody = step.who && !step.agentId;
	const next = (label: string, id: string | null) => (
		<span className={styles.next}>
			<ArrowRightIcon aria-hidden="true" strokeWidth={1.5} />
			{label} <StatusChip id={id} />
		</span>
	);
	let lines: ReactNode;
	switch (step.kind) {
		case "work":
			lines = (
				<>
					{step.progressId ? next(t("during the work —"), step.progressId) : null}
					{next(t("after the check —"), step.toId)}
				</>
			);
			break;
		case "groom":
			lines = next(t("when no questions are left —"), step.toId);
			break;
		case "council":
			lines = (
				<>
					<span className={styles.note}>
						{t("Opinions: {memberIds}", {memberIds: step.memberIds.map(id => ws.member(id)?.name ?? t("disconnected agent")).join(", ")})}
					</span>
					{next(
						t("summed up by {name}, then —", {name: step.who ? whoNames[step.who] : ((step.agentId && ws.member(step.agentId)?.name) ?? t("disconnected agent"))}),
						step.toId
					)}
				</>
			);
			break;
		case "review": {
			if (step.reviewThreshold === null) {
				lines = (
					<>
						{next(t("after the report —"), step.toId)}
						<span className={styles.note}>{t("No threshold: the evaluator only writes a report.")}</span>
					</>
				);
				break;
			}
			const bar = scoreText(step.reviewThreshold);
			lines = (
				<>
					{next(`${passes(step.reviewRule, bar)} —`, step.toId)}
					<span className={styles.next}>
						<ArrowRightIcon aria-hidden="true" strokeWidth={1.5} />
						{/* One run of text, so that a long line wraps under itself and not under the arrow. */}
						<span className={styles.flow}>
							{fails(step.reviewRule, bar)} —{" "}
							{step.agentBack ? (
								<>
									{t("an agent's work to its own status, a person's work to")}{" "}
									<StatusChip id={step.returnId} />
								</>
							) : (
								<StatusChip id={step.returnId} />
							)}
						</span>
					</span>
					<span className={styles.note}>
						{step.reviewReturns
							? t("At most {n} return per issue, then a person decides.|At most {n} returns per issue, then a person decides.", {n: step.reviewReturns})
							: t("No returns: a person decides on work below the threshold right away.")}
					</span>
				</>
			);
			break;
		}
	}
	return (
		<div className={styles.step}>
			<div className={styles.stepHead}>
				<Badge variant="outline">{kindName(step.kind)}</Badge>
				{step.kind === "council" ? null : <Who step={step} />}
			</div>
			<div className={styles.lines}>{lines}</div>
			{nobody ? (
				<p className={styles.warning}>
					{step.who === "checker" ? t("The team has no checker: the issue waits here for a person.") : t("The team has no lead: the step does not work until you choose one.")}
				</p>
			) : null}
			{off ? (
				<p className={styles.warning}>
					{t("The agent of this step is turned off or disconnected: the step does not work until it is turned on.")}
				</p>
			) : null}
		</div>
	);
}

/**
 * The path of an issue: every status of the workspace in order, and what happens to an issue there. `steps` is null when
 * the path is not editable here: then `shown` is the path the project follows.
 */
export function TaskPath({
	steps,
	agents,
	countIn,
	onChange,
}: {
	steps: PathStep[];
	agents: PathAgent[];
	/** Projects that follow this path: what a new step would take at once is counted there. */
	countIn: string[];
	/** Without it the path is only shown. */
	onChange?: (steps: PathStep[]) => void;
}) {
	const ws = useWorkspace();
	const [editing, setEditing] = useState<Status | null>(null);
	const statuses = [...ws.statuses].sort((a, b) => a.position - b.position);
	const stepOf = (status: Status) => steps.find(step => step.statusId === status.id);
	const reached = new Set(steps.flatMap(step => [step.toId, step.returnId]));
	const working = new Set(steps.map(step => step.progressId));

	return (
		<>
			<ol className={styles.path}>
				{statuses.map(status => {
					const step = stepOf(status);
					const end = isEnd(status);
					return (
						<li
							key={status.id}
							className={styles.row}
							data-step={step ? "" : undefined}
							data-end={end ? "" : undefined}
						>
							<div className={styles.status}>
								<StatusIcon type={status.type} step={startedStep(status, ws.statuses)} />
								<span>{status.name}</span>
							</div>
							<div className={styles.body}>
								{step ? (
									<StepSummary step={step} agents={agents} />
								) : (
									<p className={styles.idle}>
										{end
											? t("The path ends here.")
											: working.has(status.id) && !reached.has(status.id)
												? t("The issue stays here while an agent works on it.")
												: reached.has(status.id)
													? t("The issue waits for a person to move it on by hand.")
													: t("Agents do not pick up issues here.")}
									</p>
								)}
							</div>
							{onChange && !end ? (
								<div className={styles.actions}>
									{step ? (
										<>
											<Button
												type="button"
												variant="ghost"
												size="icon-sm"
												aria-label={t("Edit the step in {name}", {name: status.name})}
												onClick={() => setEditing(status)}
											>
												<PencilIcon aria-hidden="true" strokeWidth={1.5} />
											</Button>
											<Button
												type="button"
												variant="ghost"
												size="icon-sm"
												aria-label={t("Remove the step from {name}", {name: status.name})}
												onClick={() =>
													onChange(steps.filter(item => item !== step))
												}
											>
												<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
											</Button>
										</>
									) : (
										<Button
											type="button"
											variant="outline"
											size="sm"
											onClick={() => setEditing(status)}
										>
											<PlusIcon aria-hidden="true" strokeWidth={1.5} />
											{t("Step")}
										</Button>
									)}
								</div>
							) : null}
						</li>
					);
				})}
			</ol>
			{onChange ? (
				<StepDialog
					status={editing}
					step={editing ? stepOf(editing) : undefined}
					steps={steps}
					agents={agents}
					countIn={countIn}
					onClose={() => setEditing(null)}
					onSave={step =>
						onChange([...steps.filter(item => item.statusId !== step.statusId), step])
					}
				/>
			) : null}
		</>
	);
}

/** A list of statuses to choose from; `none` adds an empty choice. */
function StatusSelect({
	label,
	value,
	statuses,
	none,
	note,
	onChange,
}: {
	label: string;
	value: string | null;
	statuses: Status[];
	none?: string;
	note?: ReactNode;
	onChange: (value: string | null) => void;
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<NativeSelect
				id={id}
				value={value ?? ""}
				onChange={event => onChange(event.target.value || null)}
			>
				{none !== undefined || !value ? (
					<NativeSelectOption value="">{none ?? t("Choose a status")}</NativeSelectOption>
				) : null}
				{statuses.map(status => (
					<NativeSelectOption key={status.id} value={status.id}>
						{status.name}
					</NativeSelectOption>
				))}
			</NativeSelect>
			{note}
		</Field>
	);
}

/** A first guess for a new step in the status: what such a status is usually for. */
function guess(status: Status, statuses: Status[], agents: PathAgent[], steps: PathStep[]): PathStep {
	const named = agents.find(agent => agent.user.name.toLowerCase() === status.name.toLowerCase());
	const kind: StepKind = named
		? "work"
		: status.type === "backlog"
			? "groom"
			: status.type === "unstarted"
				? "work"
				: "review";
	const agent = named ?? agents.find(item => item.enabled) ?? agents[0];
	const after = statuses.filter(item => item.position > status.position && item.id !== status.id);
	const firstOf = (...types: Status["type"][]) => after.find(item => types.includes(item.type))?.id;
	const sameAsOthers = steps.find(step => step.kind === kind)?.toId;
	const toId =
		(sameAsOthers !== status.id ? sameAsOthers : undefined) ??
		(kind === "groom"
			? firstOf("unstarted")
			: kind === "review"
				? firstOf("completed")
				: firstOf("started")) ??
		after[0]?.id ??
		"";
	return {
		kind,
		statusId: status.id,
		agentId: agent?.id ?? null,
		// A status with the name of an agent is that agent's own.
		who: named ? null : TEAM[kind][0],
		memberIds: [],
		progressId: null,
		toId,
		returnId: statuses.find(item => item.type === "unstarted" && item.id !== status.id)?.id ?? null,
		agentBack: true,
		reviewThreshold: null,
		reviewRule: "average",
		reviewReturns: 3,
	};
}

function StepDialog({
	status,
	step,
	steps,
	agents,
	countIn,
	onClose,
	onSave,
}: {
	status: Status | null;
	step: PathStep | undefined;
	steps: PathStep[];
	agents: PathAgent[];
	countIn: string[];
	onClose: () => void;
	onSave: (step: PathStep) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const statuses = [...ws.statuses].sort((a, b) => a.position - b.position);
	const [draft, setDraft] = useState<PathStep | null>(null);
	// Text, so that the threshold can be empty (the evaluator only reports) and both can be typed freely.
	const [thresholdText, setThresholdText] = useState("");
	const [returnsText, setReturnsText] = useState("");
	useEffect(() => {
		const next = status ? (step ?? guess(status, statuses, agents, steps)) : null;
		setDraft(next);
		setThresholdText(next?.reviewThreshold?.toString() ?? "");
		setReturnsText(String(next?.reviewReturns ?? 3));
		// Read once as the dialog opens: later changes of the lists must not reset what is being chosen.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [status, step]);
	if (!status || !draft) return null;

	// Scores are whole numbers, so an average is worth a tenth at most.
	const threshold = thresholdText.trim()
		? Math.round(Number(thresholdText.trim().replace(",", ".")) * 10) / 10
		: null;
	const thresholdOk = threshold === null || (threshold > 0 && threshold <= 10);
	const returns = Number(returnsText);
	const returnsOk = returnsText.trim() !== "" && Number.isInteger(returns) && returns >= 0 && returns <= 100;

	const change = (part: Partial<PathStep>) => setDraft({...draft, ...part});
	const others = statuses.filter(item => item.id !== status.id);
	// While the agent works the issue must not stand where some step would take it.
	const taken = new Set(steps.filter(item => item.statusId !== status.id).map(item => item.statusId));
	const progress = others.filter(
		item => !taken.has(item.id) && item.id !== draft.toId && !isEnd(item)
	);
	const kind = KINDS.find(item => item.value === draft.kind)!;
	const agent = draft.who ? undefined : agents.find(item => item.id === draft.agentId);
	const ready =
		Boolean((draft.who || draft.agentId) && draft.toId && draft.toId !== status.id) &&
		(draft.kind !== "council" || draft.memberIds.length > 0) &&
		(draft.kind !== "review" || (Boolean(draft.returnId) && thresholdOk && returnsOk));
	const nextLabel = {
		groom: t("Where to move after grooming"),
		work: t("Where to move after the check"),
		council: t("Where to move after the summary"),
		review:
			threshold === null || !thresholdOk
				? t("Where to move after the evaluation")
				: t("Where to move if {passes}", {passes: passes(draft.reviewRule, thresholdText.trim())}),
	}[draft.kind];
	// Any other status than the agent's own may be full of issues, and the agent would start on them at once.
	const takesAll =
		draft.kind === "council" || (agent && agent.user.name.toLowerCase() === status.name.toLowerCase())
			? null
			: draft.who
				? whoNames[draft.who]
				: agent?.user.name;

	return (
		<Dialog open onOpenChange={open => (open ? null : onClose())}>
			<DialogContent className={styles.dialog} closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Step in {name}", {name: status.name})}</DialogTitle>
					<DialogDescription>
						{t("What the agent does with an issue in this status and where it moves it next.")}
					</DialogDescription>
				</DialogHeader>
				<div className={styles.dialogForm}>
					<ToggleGroup
						aria-label={t("What the agent does")}
						variant="outline"
						value={[draft.kind]}
						onValueChange={([value]) => value && change({kind: value as StepKind, ...(draft.who && {who: TEAM[value as StepKind][0]})})}
					>
						{KINDS.map(item => (
							<ToggleGroupItem key={item.value} value={item.value}>
								{item.label}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
					<p className={styles.hint}>{kind.hint}</p>
					<Field>
						<FieldLabel htmlFor={`${id}-agent`}>
							{draft.kind === "council" ? t("Who sums up") : t("Who does it")}
						</FieldLabel>
						<NativeSelect
							id={`${id}-agent`}
							value={draft.who ?? draft.agentId ?? ""}
							onChange={event => {
								const who = TEAM[draft.kind].find(item => item === event.target.value);
								change(who ? {who} : {who: null, agentId: event.target.value});
							}}
						>
							{TEAM[draft.kind].map(who => (
								<NativeSelectOption key={who} value={who}>
									{whoNames[who]}
								</NativeSelectOption>
							))}
							{draft.who || draft.agentId ? null : (
								<NativeSelectOption value="">{t("Choose an agent")}</NativeSelectOption>
							)}
							{agents.map(item => (
								<NativeSelectOption key={item.id} value={item.id}>
									{item.user.name}
									{item.enabled ? "" : t(" (off)")}
								</NativeSelectOption>
							))}
						</NativeSelect>
						{draft.who === "performer" ? (
							<FieldDescription>
								{t("The agent an issue is given to, or one of its role, or the lead when it has neither.")}
							</FieldDescription>
						) : null}
						{agent && !agent.enabled ? (
							<FieldDescription>
								{t("The agent is off: the step will work once its “Picks up issues” setting is on.")}
							</FieldDescription>
						) : null}
					</Field>
					{draft.kind === "council" ? (
						<fieldset className={styles.members}>
							<legend>{t("Participants")}</legend>
							{agents.map(item => (
								<label
									key={item.id}
									className={styles.check}
									htmlFor={`${id}-member-${item.id}`}
								>
									<Checkbox
										id={`${id}-member-${item.id}`}
										checked={draft.memberIds.includes(item.id)}
										onCheckedChange={on =>
											change({
												memberIds: on
													? [...draft.memberIds, item.id]
													: draft.memberIds.filter(
															member => member !== item.id
														),
											})
										}
									/>
									{item.user.name}
								</label>
							))}
						</fieldset>
					) : null}
					{draft.kind === "review" ? (
						<div className={styles.bar}>
							<Field>
								<FieldLabel htmlFor={`${id}-rule`}>{t("Compare with the threshold")}</FieldLabel>
								<NativeSelect
									id={`${id}-rule`}
									value={draft.reviewRule}
									onChange={event => change({reviewRule: event.target.value as ReviewRule})}
								>
									{RULES.map(rule => (
										<NativeSelectOption key={rule.value} value={rule.value}>
											{rule.label}
										</NativeSelectOption>
									))}
								</NativeSelect>
							</Field>
							<Field>
								<FieldLabel htmlFor={`${id}-threshold`}>{t("Threshold")}</FieldLabel>
								<Input
									id={`${id}-threshold`}
									inputMode="decimal"
									value={thresholdText}
									placeholder={t("Never send back")}
									aria-invalid={!thresholdOk || undefined}
									onChange={event => setThresholdText(event.target.value)}
								/>
								{thresholdOk ? null : <FieldError>{t("From 0.1 to 10.")}</FieldError>}
							</Field>
							<Field>
								<FieldLabel htmlFor={`${id}-returns`}>{t("Maximum returns")}</FieldLabel>
								<Input
									id={`${id}-returns`}
									type="number"
									min={0}
									max={100}
									value={returnsText}
									aria-invalid={!returnsOk || undefined}
									onChange={event => setReturnsText(event.target.value)}
								/>
								{returnsOk ? null : <FieldError>{t("A whole number from 0 to 100.")}</FieldError>}
							</Field>
							<FieldDescription className={styles.barNote}>
								{draft.reviewRule === "minimum" ? t("Work goes back if any score is below the threshold. When the returns run out, a person decides. With an empty threshold the evaluator only writes a report.") : t("Work goes back if the average score is below the threshold. When the returns run out, a person decides. With an empty threshold the evaluator only writes a report.")}
							</FieldDescription>
						</div>
					) : null}
					{draft.kind === "work" ? (
						<StatusSelect
							label={t("While the agent works")}
							value={draft.progressId}
							statuses={progress}
							none={t("Keep in {name}", {name: status.name})}
							note={
								<FieldDescription>
									{t("The app moves the issue here when the agent starts.")}
								</FieldDescription>
							}
							onChange={progressId => change({progressId})}
						/>
					) : null}
					<StatusSelect
						label={nextLabel}
						value={draft.toId || null}
						statuses={others}
						onChange={toId => change({toId: toId ?? ""})}
					/>
					{draft.kind === "review" ? (
						<>
							<label className={styles.check} htmlFor={`${id}-back`}>
								<Checkbox
									id={`${id}-back`}
									checked={draft.agentBack}
									onCheckedChange={agentBack => change({agentBack})}
								/>
								{t("Return an agent's work below the threshold to the status of its work step")}
							</label>
							<StatusSelect
								label={
									draft.agentBack
										? t("Where to return a person's work")
										: t("Where to return work below the threshold")
								}
								value={draft.returnId}
								statuses={others}
								onChange={returnId => change({returnId})}
							/>
						</>
					) : null}
					{takesAll ? (
						<TakesAll name={takesAll} status={status} projects={countIn} />
					) : null}
				</div>
				<DialogFooter>
					<Button type="button" variant="outline" onClick={onClose}>
						{t("Cancel")}
					</Button>
					<Button
						type="button"
						disabled={!ready}
						onClick={() => {
							onSave(
								draft.kind === "review"
									? {...draft, reviewThreshold: threshold, reviewReturns: returns}
									: draft
							);
							onClose();
						}}
					>
						{t("Done")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** How many issues the agent would start on right after the save. */
function TakesAll({name, status, projects}: {name: string; status: Status; projects: string[]}) {
	const ws = useWorkspace();
	const [count, setCount] = useState<number | null>(null);
	const projectKey = projects.join();
	useEffect(() => {
		let current = true;
		setCount(null);
		const project = projectKey.split(",").filter(Boolean);
		// Without projects the API would count the issues of all of them.
		const request = project.length
			? api
					.issues(ws.slug, {project, status: [status.id]})
					.then(issues => issues.filter(issue => !issue.video).length)
			: Promise.resolve(0);
		request.then(
			total => current && setCount(total),
			() => undefined
		);
		return () => {
			current = false;
		};
	}, [ws.slug, status.id, projectKey]);
	return (
		<p className={styles.warning} role="status">
			{t("{name} will take every issue in {name2}.{part}", {name, name2: status.name, part: count === null ? null : t(" The projects on this path have {count} there now.", {count})})}
		</p>
	);
}
