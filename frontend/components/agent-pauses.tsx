"use client";

import {PauseIcon, PlayIcon} from "lucide-react";
import {useId, useState, type FormEvent} from "react";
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
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/ui/select";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Pause, type PauseInput, type PauseWork} from "@/lib/api";
import {announceIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import styles from "./agent-pauses.module.css";

const workNames: Record<PauseWork, string> = {
	issues: "Regular issues",
	assets: "Assets",
	models: "3D models outside sets, and references",
	videos: "Videos",
	builds: "Project builds",
	analyses: "Analyses",
};

type Target = "all" | "project" | "work" | "issue";
const targets: {value: Target; label: string}[] = [
	{value: "all", label: "All agent work"},
	{value: "project", label: "Project"},
	{value: "work", label: "Type of work"},
	{value: "issue", label: "Issue"},
];

type Term = "none" | "30m" | "1h" | "3h" | "morning";
const terms: {value: Term; label: string}[] = [
	{value: "none", label: "Until I resume"},
	{value: "30m", label: "30 minutes"},
	{value: "1h", label: "1 hour"},
	{value: "3h", label: "3 hours"},
	{value: "morning", label: "Until 9 AM"},
];

/** When a pause of this term ends, counted from now. */
function untilOf(term: Term, now = new Date()): string | null {
	if (term === "none") return null;
	if (term === "morning") {
		const morning = new Date(now);
		morning.setHours(9, 0, 0, 0);
		if (morning <= now) morning.setDate(morning.getDate() + 1);
		return morning.toISOString();
	}
	const minutes = {"30m": 30, "1h": 60, "3h": 180}[term];
	return new Date(now.getTime() + minutes * 60_000).toISOString();
}

const time = new Intl.DateTimeFormat("en-US", {hour: "2-digit", minute: "2-digit", hourCycle: "h23"});
const dayAndTime = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit", hourCycle: "h23",
});

function untilText(until: string | null): string {
	if (!until) return "no end time";
	const end = new Date(until);
	return `until ${(end.toDateString() === new Date().toDateString() ? time : dayAndTime).format(end)}`;
}

/** What the pause covers, in words. */
export function pauseTarget(pause: Pause, projectName: (id: string) => string | undefined): string {
	if (pause.issue) return `${pause.issue.identifier} · ${pause.issue.title}`;
	if (pause.projectId) return `Project “${projectName(pause.projectId) ?? "deleted"}”`;
	if (pause.work) return workNames[pause.work];
	return "All agent work";
}

/** The pauses in force, each with a way to resume the work. */
export function PauseList({pauses, onChange}: {pauses: Pause[]; onChange: () => Promise<void>}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState<string | null>(null);
	const projectName = (id: string) => ws.projects.find(project => project.id === id)?.name;

	const resume = async (pause: Pause) => {
		setBusy(pause.id);
		try {
			await api.resumeWork(ws.slug, pause.id);
			announceIssuesChanged();
			await onChange();
		} catch (cause) {
			toast.add({title: errorText(cause, "Could not resume the work."), type: "error"});
		} finally {
			setBusy(null);
		}
	};

	if (!pauses.length) return null;
	return (
		<ul className={styles.list} aria-label="Pauses">
			{pauses.map(pause => (
				<li key={pause.id} className={styles.row}>
					<Badge variant="warning">Paused</Badge>
					<div className={styles.what}>
						<strong>{pauseTarget(pause, projectName)}</strong>
						<span className={styles.muted}>
							{untilText(pause.until)} ·{" "}
							{pause.stop ? "runs in progress were stopped" : "runs in progress will finish"}
						</span>
					</div>
					<Button
						variant="outline"
						size="sm"
						disabled={busy === pause.id}
						aria-busy={busy === pause.id || undefined}
						onClick={() => void resume(pause)}
					>
						<PlayIcon aria-hidden="true" strokeWidth={1.5} />
						Resume
					</Button>
				</li>
			))}
		</ul>
	);
}

/** The button that opens the dialog of a new pause; `issue` sets it up for one issue. */
export function PauseButton({issue, onPaused}: {issue?: string; onPaused?: () => Promise<void> | void}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button variant="outline" size="sm" onClick={() => setOpen(true)}>
				<PauseIcon aria-hidden="true" strokeWidth={1.5} />
				Pause agents
			</Button>
			<PauseDialog open={open} issue={issue} onClose={() => setOpen(false)} onPaused={onPaused} />
		</>
	);
}

/** Pauses all agent work, a project, a kind of work or one issue, for a while or until resumed. */
export function PauseDialog({
	open,
	issue,
	onClose,
	onPaused,
}: {
	open: boolean;
	/** The identifier of the issue to pause; without it the owner chooses what to pause. */
	issue?: string;
	onClose: () => void;
	onPaused?: () => Promise<void> | void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const [target, setTarget] = useState<Target>(issue ? "issue" : "all");
	const [projectId, setProjectId] = useState(ws.projects[0]?.id ?? "");
	const [work, setWork] = useState<PauseWork>("assets");
	const [identifier, setIdentifier] = useState(issue ?? "");
	const [term, setTerm] = useState<Term>("none");
	const [stop, setStop] = useState(true);
	const [busy, setBusy] = useState(false);

	const projects = ws.projects.map(project => ({value: project.id, label: project.name}));
	const works = (Object.keys(workNames) as PauseWork[]).map(value => ({
		value,
		label: workNames[value],
	}));

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const input: PauseInput = {stop, until: untilOf(term)};
		if (target === "project") input.projectId = projectId;
		if (target === "work") input.work = work;
		if (target === "issue") input.issue = identifier.trim();
		setBusy(true);
		try {
			await api.pauseWork(ws.slug, input);
			announceIssuesChanged();
			await onPaused?.();
			onClose();
		} catch (cause) {
			toast.add({title: errorText(cause, "Could not pause the agents."), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel="Close">
				<DialogHeader>
					<DialogTitle>{issue ? `Pause agents on ${issue}` : "Pause agents"}</DialogTitle>
					<DialogDescription>
						Agents do not pick up paused work, but you can still start it by hand from the queue in
						the app.
					</DialogDescription>
				</DialogHeader>
				<form id={`${id}-form`} className={styles.form} onSubmit={submit}>
					{issue ? null : (
						<Field>
							<FieldLabel htmlFor={`${id}-target`}>What to pause</FieldLabel>
							<Select
								items={targets}
								value={target}
								onValueChange={value => setTarget(value as Target)}
							>
								<SelectTrigger id={`${id}-target`}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent alignItemWithTrigger={false}>
									{targets.map(item => (
										<SelectItem key={item.value} value={item.value}>
											{item.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Field>
					)}
					{target === "project" ? (
						<Field>
							<FieldLabel htmlFor={`${id}-project`}>Project</FieldLabel>
							<Select
								items={projects}
								value={projectId}
								onValueChange={value => setProjectId(value as string)}
							>
								<SelectTrigger id={`${id}-project`}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent alignItemWithTrigger={false}>
									{projects.map(item => (
										<SelectItem key={item.value} value={item.value}>
											{item.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Field>
					) : null}
					{target === "work" ? (
						<Field>
							<FieldLabel htmlFor={`${id}-work`}>Type of work</FieldLabel>
							<Select
								items={works}
								value={work}
								onValueChange={value => setWork(value as PauseWork)}
							>
								<SelectTrigger id={`${id}-work`}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent alignItemWithTrigger={false}>
									{works.map(item => (
										<SelectItem key={item.value} value={item.value}>
											{item.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Field>
					) : null}
					{target === "issue" && !issue ? (
						<Field>
							<FieldLabel htmlFor={`${id}-issue`}>Issue number</FieldLabel>
							<Input
								id={`${id}-issue`}
								value={identifier}
								placeholder="DOM-12"
								required
								onChange={event => setIdentifier(event.target.value)}
							/>
						</Field>
					) : null}
					<Field>
						<FieldLabel htmlFor={`${id}-term`}>Duration</FieldLabel>
						<Select
							items={terms}
							value={term}
							onValueChange={value => setTerm(value as Term)}
						>
							<SelectTrigger id={`${id}-term`}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent alignItemWithTrigger={false}>
								{terms.map(item => (
									<SelectItem key={item.value} value={item.value}>
										{item.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</Field>
					<label className={styles.check} htmlFor={`${id}-stop`}>
						<Checkbox id={`${id}-stop`} checked={stop} onCheckedChange={setStop} />
						<span>
							Stop runs in progress
							<span className={styles.muted}>
								{" "}
								— the agent and its programs close right away; after the pause it continues in the
								same session
							</span>
						</span>
					</label>
				</form>
				<DialogFooter>
					<Button type="button" variant="outline" onClick={onClose}>
						Cancel
					</Button>
					<Button
						type="submit"
						form={`${id}-form`}
						disabled={busy || (target === "project" && !projectId)}
						aria-busy={busy || undefined}
					>
						Pause
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
