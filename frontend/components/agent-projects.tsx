"use client";

import {useId, useState, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Switch} from "@jourloy/00/ui/switch";
import {Link} from "@/components/navigation";
import type {AutomationInput, Computer, Project} from "@/lib/api";
import {computersOf, inputOf} from "@/lib/automation";
import {rich, t} from "@/lib/language";
import {useAgentSettings, useAutomation} from "./automation";
import {LabelMark} from "./label";
import {Panel} from "./settings-panel";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import own from "./settings.module.css";

const has = (computer: Computer | undefined, projectId: string) => !computer?.reportedAt || computer.projects.includes(projectId);

/** Where agents may work: a line for each project, and what it needs behind a button. */
export function ProjectsSettings() {
	const ws = useWorkspace();
	const id = useId();
	const [state, load] = useAutomation();
	const {save, busy} = useAgentSettings(state?.automation, load);
	const [editing, setEditing] = useState<string | null>(null);
	if (!state) return null;
	if (!ws.projects.length)
		return (
			<Panel>
				<p className={app.muted}>
					{rich("No projects yet. <a>Create project</a>", {a: text => <Link href={`/w/${ws.slug}/projects`}>{text}</Link>})}
				</p>
			</Panel>
		);
	if (!state.automation)
		return (
			<Panel>
				<p className={app.muted}>{t("Projects appear here once the Domovoi app is connected.")}</p>
			</Panel>
		);

	const input = inputOf(state.automation);
	const computers = computersOf(state);
	const main = computers.find(item => item.id === input.computerId) ?? computers[0];
	const projects = [...ws.projects].sort((a, b) => a.name.localeCompare(b.name, "en"));
	const edited = projects.find(project => project.id === editing);

	/** What a line says of an open project: where it is, who helps and what is missing. */
	const about = (project: Project) => {
		const first = computers.find(item => item.id === input.projectComputers[project.id]) ?? main;
		const helpers = computers.filter(item => input.projectHelpers[project.id]?.includes(item.id) && item !== first);
		return [
			computers.length > 1 ? [first, ...helpers].map(item => item.name).join(" + ") : "",
			input.pushMain.includes(project.id) ? t("finishes in the main branch") : "",
			...[first, ...helpers]
				.filter(item => item && !has(item, project.id))
				.map(item => computers.length > 1 ? t("no folder on “{name}”, choose it in the app", {name: item.name}) : t("no folder, choose it in the app")),
		].filter(Boolean).join(" · ");
	};
	/** The new main computer comes first in the projects it helped with. */
	const lead = (computerId: string) =>
		save({
			computerId,
			projectHelpers: Object.fromEntries(
				Object.entries(input.projectHelpers).map(([projectId, list]) => [
					projectId,
					input.projectComputers[projectId] ? list : list.filter(item => item !== computerId),
				])
			),
		});

	return (
		<>
			<Panel note={t("Agents take issues and videos only from the projects that are on. Without a folder in the Domovoi app they work in the user's home folder.")}>
				<ul className={own.list} aria-label={t("Projects")}>
					{projects.map(project => {
						const on = input.projects.includes(project.id);
						const text = on ? about(project) : "";
						return (
							<li key={project.id} className={own.row}>
								<label className={own.rowText} htmlFor={`${id}-${project.id}`}>
									<span className={own.rowTitle}>
										<LabelMark color={project.color} icon={project.icon} />
										{project.name}
									</span>
									{text ? <span className={own.quiet}>{text}</span> : null}
								</label>
								{on ? (
									<Button variant="outline" size="sm" aria-label={t("Set up “{name}”", {name: project.name})} onClick={() => setEditing(project.id)}>
										{t("Set up")}
									</Button>
								) : null}
								<Switch
									id={`${id}-${project.id}`}
									checked={on}
									disabled={busy}
									onCheckedChange={next =>
										void save({projects: next ? [...input.projects, project.id] : input.projects.filter(item => item !== project.id)})
									}
								/>
							</li>
						);
					})}
				</ul>
			</Panel>
			{computers.length > 1 ? (
				<Panel title={t("Main computer")} note={t("Takes new projects, projects with no computer chosen, and analyses of markets and ideas.")}>
					<div className={app.form}>
						<NativeSelect aria-label={t("Main computer")} value={main.id} disabled={busy} onChange={event => void lead(event.target.value)}>
							{computers.map(item => (
								<NativeSelectOption key={item.id} value={item.id}>{item.name}</NativeSelectOption>
							))}
						</NativeSelect>
					</div>
				</Panel>
			) : null}
			{edited ? (
				<ProjectDialog key={edited.id} project={edited} input={input} computers={computers} main={main} busy={busy} onSave={save} onClose={() => setEditing(null)} />
			) : null}
		</>
	);
}

/** Which computers work on a project and where its work ends. */
function ProjectDialog({
	project,
	input,
	computers,
	main,
	busy,
	onSave,
	onClose,
}: {
	project: Project;
	input: AutomationInput;
	computers: Computer[];
	/** `undefined` while no computer is connected. */
	main: Computer | undefined;
	busy: boolean;
	onSave: (change: Partial<AutomationInput>) => Promise<boolean>;
	onClose: () => void;
}) {
	const id = useId();
	/** "" is the main computer, whichever it is. */
	const [chosen, setChosen] = useState(input.projectComputers[project.id] ?? "");
	const [helpers, setHelpers] = useState(input.projectHelpers[project.id] ?? []);
	const [pushes, setPushes] = useState(input.pushMain.includes(project.id));
	const first = computers.find(item => item.id === chosen) ?? main;
	const others = computers.filter(item => item !== first);
	const helping = helpers.filter(item => item !== first?.id);
	/** Computers meet only on the server, so a shared project always finishes work there. */
	const inMain = pushes || helping.length > 0;

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const {[project.id]: dropped, ...rest} = input.projectComputers;
		void dropped;
		const saved = await onSave({
			projectComputers: chosen ? {...rest, [project.id]: chosen} : rest,
			projectHelpers: {...input.projectHelpers, [project.id]: helping},
			pushMain: [...input.pushMain.filter(item => item !== project.id), ...(inMain ? [project.id] : [])],
		});
		if (saved) onClose();
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<form className={own.dialogForm} onSubmit={event => void submit(event)}>
					<DialogHeader>
						<DialogTitle>{project.name}</DialogTitle>
						<DialogDescription>
							{computers.length > 1 ? t("Which computers work on the project and where its work ends.") : t("Where work on the project ends.")}
						</DialogDescription>
					</DialogHeader>
					{main && computers.length > 1 ? (
						<>
							<Field>
								<FieldLabel htmlFor={`${id}-computer`}>{t("Computer")}</FieldLabel>
								<NativeSelect id={`${id}-computer`} value={chosen} onChange={event => setChosen(event.target.value)}>
									<NativeSelectOption value="">{t("Main: {name}", {name: main.name})}</NativeSelectOption>
									{computers.map(item => (
										<NativeSelectOption key={item.id} value={item.id}>{item.name}</NativeSelectOption>
									))}
								</NativeSelect>
								<FieldDescription>
									{t("If you hand the project to another computer, its runs in progress stop. While its computers are offline, its issues wait for them.")}
								</FieldDescription>
							</Field>
							<fieldset className={own.checks}>
								<legend>{t("Shared with")}</legend>
								{others.map(item => {
									const on = helping.includes(item.id);
									const old = [item, first].find(one => one?.reportedAt && !one.leases);
									return (
										<label key={item.id} className={own.check} htmlFor={`${id}-${item.id}`}>
											<Checkbox
												id={`${id}-${item.id}`}
												checked={on}
												onCheckedChange={value => setHelpers(value === true ? [...helping, item.id] : helping.filter(other => other !== item.id))}
											/>
											<span>
												{item.name}
												{on && old ? (
													<span className={own.quiet}> {t("— update the app on {name}", {name: old.name})}</span>
												) : on && !has(item, project.id) ? (
													<span className={own.quiet}> {t("— no path set, add it in the app")}</span>
												) : null}
											</span>
										</label>
									);
								})}
								<p className={app.muted}>
									{t("Each computer needs a folder of the project. A new issue goes to whichever has a free place first. If a computer is silent for 15 minutes, another one goes on from its last saved commits. Measurements and analyses stay on the computer chosen above.")}
								</p>
							</fieldset>
						</>
					) : null}
					<Field>
						<label className={own.check} htmlFor={`${id}-main`}>
							<Checkbox id={`${id}-main`} checked={inMain} disabled={helping.length > 0} onCheckedChange={value => setPushes(value === true)} />
							<span>
								{t("Finish work in the main branch on the server")}
								{helping.length ? <span className={own.quiet}> {t("— always on for a shared project")}</span> : null}
							</span>
						</label>
						<FieldDescription>
							{t("Agents start from the newest main branch of the origin server and push their work there. An issue moves on, and an accepted 3D model counts as saved, only once its commits are in that branch. Turn it on if a push to main is safe, for example does not release the project by itself.")}
						</FieldDescription>
					</Field>
					<DialogFooter>
						<Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("Cancel")}</Button>
						<Button type="submit" disabled={busy} aria-busy={busy || undefined}>{t("Save")}</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
