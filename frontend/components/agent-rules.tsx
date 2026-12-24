"use client";

import {ChevronDownIcon} from "lucide-react";
import Link from "next/link";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type AgentRules, type Computer, type Project} from "@/lib/api";
import {computersOf} from "@/lib/automation";
import {REPOSITORY} from "@/lib/releases";
import {useAutomation} from "./automation";
import {useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./automation.module.css";

const LONGEST = 10_000;

/** The rules of the workspace, read again when something changes; null until they are read and with an older API. */
function useRules(): [AgentRules | null, () => Promise<void>] {
	const {slug} = useWorkspace();
	const [rules, setRules] = useState<AgentRules | null>(null);
	const load = useCallback(() => api.rules(slug).then(setRules, () => undefined), [slug]);
	useEffect(() => void load(), [load]);
	useIssuesChanged(load);
	return [rules, load];
}

/** The rules every agent gets in every project, and what an agent is told in the end. */
export function RulesSettings({computers}: {computers: Computer[]}) {
	const ws = useWorkspace();
	const id = useId();
	const [rules, load] = useRules();
	const [draft, setDraft] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	if (!rules) return null;

	const text = draft ?? rules.text;
	const dirty = text.trim() !== rules.text;
	const own = ws.projects.filter(project => rules.projects[project.id]);
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			await api.saveRules(ws.slug, text);
			await load();
			setDraft(null);
			toast.add({title: "Rules saved"});
		} catch (cause) {
			setError(errorText(cause, "Could not save the rules. Try again."));
		} finally {
			setBusy(false);
		}
	};

	return (
		<section className={styles.group} aria-labelledby={`${id}-title`}>
			<div className={styles.groupHead}>
				<h3 id={`${id}-title`} className={styles.groupTitle}>
					Rules for agents
				</h3>
				<p className={app.muted}>
					How agents work in every project, on every computer: the order of work, commits, language. Each run starts
					with the latest text, and nothing is written into the AGENTS.md or CLAUDE.md of your projects.
				</p>
			</div>
			<form className={styles.notes} onSubmit={submit}>
				<Textarea
					aria-label="Common rules for agents"
					value={text}
					rows={10}
					maxLength={LONGEST}
					readOnly={!ws.isOwner}
					onChange={event => setDraft(event.target.value)}
				/>
				<p className={app.muted}>
					{rules.custom
						? "This is your own text: updates of Domovoi do not change it."
						: "This is the standard text. It changes with updates of Domovoi until you edit it."}
				</p>
				{error ? <FieldError>{error}</FieldError> : null}
				{ws.isOwner ? (
					<div className={styles.saveActions}>
						{text.trim() === rules.standard ? null : (
							<Button type="button" variant="ghost" disabled={busy} onClick={() => setDraft(rules.standard)}>
								Use the standard text
							</Button>
						)}
						{dirty ? (
							<Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(null)}>
								Cancel
							</Button>
						) : null}
						<Button type="submit" disabled={!dirty || busy} aria-busy={busy || undefined}>
							Save
						</Button>
					</div>
				) : null}
			</form>
			<p className={app.muted}>
				Rules for one project are in the menu of its page, under “Rules for agents”.
				{own.length ? " Projects that have them: " : ""}
				{own.map((project, index) => (
					<span key={project.id}>
						{index ? ", " : ""}
						<Link href={`/w/${ws.slug}/projects/${project.id}`}>{project.name}</Link>
					</span>
				))}
				{own.length ? "." : ""}
			</p>
			<RulesPreview computers={computers} saved={rules} />
		</section>
	);
}

/** The rules of one project, on top of the common ones. */
export function ProjectRulesDialog({project, onClose}: {project: Project; onClose: () => void}) {
	const ws = useWorkspace();
	const [rules] = useRules();
	const [automation] = useAutomation();
	const [draft, setDraft] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const saved = rules?.projects[project.id] ?? "";
	const text = draft ?? saved;

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			await api.saveProjectRules(ws.slug, project.id, text);
			toast.add({title: "Rules saved"});
			onClose();
		} catch (cause) {
			setError(errorText(cause, "Could not save the rules. Try again."));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel="Close" className={app.createDialog}>
				<form className={app.createForm} onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>Rules for agents</DialogTitle>
						<DialogDescription>
							How agents work in “{project.name}”. They add to the common rules and win where the two disagree. Keep what
							describes the code itself in the AGENTS.md of the repository.
						</DialogDescription>
					</DialogHeader>
					<Textarea
						aria-label={`Rules for agents in “${project.name}”`}
						value={text}
						rows={8}
						maxLength={LONGEST}
						disabled={!rules}
						placeholder="For example: do not touch the folder Plugins, ask before adding a dependency"
						onChange={event => setDraft(event.target.value)}
					/>
					{rules ? <RulesPreview computers={computersOf(automation)} saved={rules} project={project} /> : null}
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={text.trim() === saved || busy} aria-busy={busy || undefined}>
							Save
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
			cause => alive && setError(errorText(cause, "Could not read the rules. Try again."))
		);
		return () => {
			alive = false;
		};
	}, [open, ws.slug, projectId, computerId, notes, saved]);

	return (
		<Collapsible open={open} onOpenChange={setOpen}>
			<CollapsibleTrigger type="button" className={styles.notesTrigger}>
				<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				<span>Show what an agent gets</span>
			</CollapsibleTrigger>
			<CollapsibleContent>
				<div className={styles.notes}>
					{project && computers.length < 2 ? null : (
						<div className={styles.scope}>
							{project ? null : (
								<Field className={styles.scopeField}>
									<FieldLabel htmlFor={`${id}-project`}>Project</FieldLabel>
									<NativeSelect id={`${id}-project`} value={picked} onChange={event => setPicked(event.target.value)}>
										<NativeSelectOption value="">No project</NativeSelectOption>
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
									<FieldLabel htmlFor={`${id}-computer`}>Computer</FieldLabel>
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
						<pre className={styles.preview} tabIndex={0} aria-label="Rules as an agent gets them">
							{text || "There are no rules: the agent gets only its task."}
						</pre>
					)}
					<p className={app.muted}>
						This is the saved text. The app adds{" "}
						<a href={`${REPOSITORY}/blob/main/desktop/prompts/system.md`} target="_blank" rel="noopener noreferrer">
							Domovoi’s own instructions
						</a>{" "}
						and the task, and the agent reads the AGENTS.md or CLAUDE.md of the project by itself.
					</p>
				</div>
			</CollapsibleContent>
		</Collapsible>
	);
}
