"use client";

import {PauseIcon, PlayIcon} from "lucide-react";
import {useId, useState, type FormEvent} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@jourloy/00/cast/dialog";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/cast/select";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Pause, type PauseInput, type PauseWork, type Project} from "@/lib/api";
import {perLanguage, rich, t} from "@/lib/language";
import {announceIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import styles from "./agent-pauses.module.css";

const workNames: Record<PauseWork, string> = {
	get issues() { return t("Regular issues"); },
	get assets() { return t("Assets"); },
	get models() { return t("3D models outside sets, and references"); },
	get videos() { return t("Videos"); },
	get articles() { return t("Articles"); },
	get builds() { return t("Project builds"); },
	get analyses() { return t("Analyses"); },
};

type Target = "all" | "project" | "work" | "issue";
const targets: {value: Target; label: string}[] = [
	{value: "all", get label() { return t("All agent work"); }},
	{value: "project", get label() { return t("Project"); }},
	{value: "work", get label() { return t("Type of work"); }},
	{value: "issue", get label() { return t("Issue"); }},
];

type Term = "none" | "30m" | "1h" | "3h" | "morning";
const terms: {value: Term; label: string}[] = [
	{value: "none", get label() { return t("Until I resume"); }},
	{value: "30m", get label() { return t("30 minutes"); }},
	{value: "1h", get label() { return t("1 hour"); }},
	{value: "3h", get label() { return t("3 hours"); }},
	{value: "morning", get label() { return t("Until 9 AM"); }},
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

const time = perLanguage(locale => new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hourCycle: "h23"}));
const dayAndTime = perLanguage(locale => new Intl.DateTimeFormat(locale, {
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit", hourCycle: "h23",
}));

function untilText(until: string | null): string {
	if (!until) return t("no end time");
	const end = new Date(until);
	return t("until {time}", {time: (end.toDateString() === new Date().toDateString() ? time() : dayAndTime()).format(end)});
}

/** What the pause covers, in words. */
export function pauseTarget(pause: Pause, projectName: (id: string) => string | undefined): string {
	if (pause.issue) return `${pause.issue.identifier} · ${pause.issue.title}`;
	if (pause.projectId) {
		const name = projectName(pause.projectId);
		return name === undefined ? t("Deleted project") : t("Project “{name}”", {name});
	}
	if (pause.work) return workNames[pause.work];
	return t("All agent work");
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
			toast.add({title: errorText(cause, t("Could not resume the work.")), type: "error"});
		} finally {
			setBusy(null);
		}
	};

	if (!pauses.length) return null;
	return (
		<ul className={styles.list} aria-label={t("Pauses")}>
			{pauses.map(pause => (
				<li key={pause.id} className={styles.row}>
					<Badge variant="warning">{t("Paused")}</Badge>
					<div className={styles.what}>
						<strong>{pauseTarget(pause, projectName)}</strong>
						<span className={styles.muted}>
							{untilText(pause.until)} ·{" "}
							{pause.stop ? t("runs in progress were stopped") : t("runs in progress will finish")}
						</span>
					</div>
					{ws.isOwner ? (
						<Button
							variant="outline"
							size="sm"
							disabled={busy === pause.id}
							aria-busy={busy === pause.id || undefined}
							onClick={() => void resume(pause)}
						>
							<PlayIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Resume")}
						</Button>
					) : null}
				</li>
			))}
		</ul>
	);
}

/** The button that opens the dialog of a new pause; `project` sets it up for one project. */
export function PauseButton({project, onPaused}: {project?: Project; onPaused?: () => Promise<void> | void}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button variant="outline" size="sm" onClick={() => setOpen(true)}>
				<PauseIcon aria-hidden="true" strokeWidth={1.5} />
				{t("Pause agents")}
			</Button>
			<PauseDialog open={open} project={project} onClose={() => setOpen(false)} onPaused={onPaused} />
		</>
	);
}

/** Pauses all agent work, a project, a kind of work or one issue, for a while or until resumed. */
export function PauseDialog({
	open,
	issue,
	project,
	onClose,
	onPaused,
}: {
	open: boolean;
	/** The identifier of the issue to pause, or the project; without them the owner chooses what to pause. */
	issue?: string;
	project?: Project;
	onClose: () => void;
	onPaused?: () => Promise<void> | void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const [target, setTarget] = useState<Target>(issue ? "issue" : project ? "project" : "all");
	const [projectId, setProjectId] = useState(project?.id ?? ws.projects[0]?.id ?? "");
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
			toast.add({title: errorText(cause, t("Could not pause the agents.")), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{issue ? t("Pause agents on {issue}", {issue}) : project ? t("Pause agents in “{name}”", {name: project.name}) : t("Pause agents")}</DialogTitle>
					<DialogDescription>
						{t("Agents do not pick up paused work, but you can still start it by hand on the “Now” page.")}
					</DialogDescription>
				</DialogHeader>
				<form id={`${id}-form`} className={styles.form} onSubmit={submit}>
					{issue || project ? null : (
						<Field>
							<FieldLabel htmlFor={`${id}-target`}>{t("What to pause")}</FieldLabel>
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
					{target === "project" && !project ? (
						<Field>
							<FieldLabel htmlFor={`${id}-project`}>{t("Project")}</FieldLabel>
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
							<FieldLabel htmlFor={`${id}-work`}>{t("Type of work")}</FieldLabel>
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
							<FieldLabel htmlFor={`${id}-issue`}>{t("Issue number")}</FieldLabel>
							<Input
								id={`${id}-issue`}
								value={identifier}
								placeholder={t("DOM-12")}
								required
								onChange={event => setIdentifier(event.target.value)}
							/>
						</Field>
					) : null}
					<Field>
						<FieldLabel htmlFor={`${id}-term`}>{t("Duration")}</FieldLabel>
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
							{rich("Stop runs in progress<span> — the agent and its programs close right away; after the pause it continues in the same session</span>", {span: text => <span className={styles.muted}>{text}</span>})}
						</span>
					</label>
				</form>
				<DialogFooter>
					<Button type="button" variant="outline" onClick={onClose}>
						{t("Cancel")}
					</Button>
					<Button
						type="submit"
						form={`${id}-form`}
						disabled={busy || (target === "project" && !projectId)}
						aria-busy={busy || undefined}
					>
						{t("Pause")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
