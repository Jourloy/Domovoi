"use client";

import {ArrowDownIcon, ArrowUpIcon, Trash2Icon} from "lucide-react";
import {useId, useState, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {api, errorText, type Label, type PathStep, type Status, type StatusType} from "@/lib/api";
import {startedStep, statusTypeNames, statusTypeOrder} from "@/lib/format";
import {defaultLook} from "@/lib/labels";
import {t} from "@/lib/language";
import {useAutomation} from "./automation";
import {Confirm} from "./confirm";
import {failed} from "./feedback";
import {StatusIcon} from "./icons";
import {LabelLookPicker} from "./label";
import {NameEditor} from "./name-editor";
import {Panel} from "./settings-panel";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";
import own from "./settings.module.css";

function DeleteStatus({status, task}: {status: Status; task?: string}) {
	const ws = useWorkspace();
	const others = ws.statuses.filter(item => item.id !== status.id && !item.agentId);
	const [open, setOpen] = useState(false);
	const [moveTo, setMoveTo] = useState(others[0]?.id ?? "");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const id = useId();

	const remove = async () => {
		setBusy(true);
		setError(null);
		try {
			await api.deleteStatus(ws.slug, status.id, moveTo || undefined);
			await ws.reload();
			setOpen(false);
		} catch (cause) {
			setError(errorText(cause, t("Could not delete the status.")));
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<Button variant="ghost" size="icon" aria-label={t("Delete status {name}", {name: status.name})} onClick={() => setOpen(true)}>
				<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent closeLabel={t("Close")}>
					<DialogHeader>
						<DialogTitle>{t("Delete status “{name}”?", {name: status.name})}</DialogTitle>
						<DialogDescription>
							{t("Issues with this status will move to the one you choose.")}
							{task ? ` ${t("Agents work in this status: after it is gone, issues go through the rest of them.")}` : ""}
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={id}>{t("Move issues to")}</FieldLabel>
						<NativeSelect id={id} value={moveTo} onChange={event => setMoveTo(event.target.value)}>
							{others.map(item => (
								<NativeSelectOption key={item.id} value={item.id}>
									{item.name}
								</NativeSelectOption>
							))}
						</NativeSelect>
					</Field>
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button variant="outline" onClick={() => setOpen(false)}>
							{t("Cancel")}
						</Button>
						<Button variant="destructive" disabled={busy} aria-busy={busy || undefined} onClick={() => void remove()}>
							{t("Delete status")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

function NewStatus() {
	const ws = useWorkspace();
	const id = useId();
	const typeId = useId();
	const [name, setName] = useState("");
	const [type, setType] = useState<StatusType>("started");
	const [busy, setBusy] = useState(false);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!name.trim()) return;
		setBusy(true);
		try {
			await api.createStatus(ws.slug, {name: name.trim(), type});
			await ws.reload();
			setName("");
		} catch (cause) {
			failed(cause, t("Could not add the status."));
		} finally {
			setBusy(false);
		}
	};

	return (
		<form className={styles.inline} onSubmit={submit}>
			<Field>
				<FieldLabel htmlFor={id}>{t("New status")}</FieldLabel>
				<Input id={id} value={name} maxLength={40} placeholder={t("For example, In Review")} onChange={event => setName(event.target.value)} />
			</Field>
			<Field>
				<FieldLabel htmlFor={typeId}>{t("Group")}</FieldLabel>
				<NativeSelect id={typeId} value={type} onChange={event => setType(event.target.value as StatusType)}>
					{statusTypeOrder.map(item => (
						<NativeSelectOption key={item} value={item}>
							{statusTypeNames[item]}
						</NativeSelectOption>
					))}
				</NativeSelect>
			</Field>
			<Button type="submit" variant="outline" disabled={busy || !name.trim()} aria-busy={busy || undefined}>
				{t("Add")}
			</Button>
		</form>
	);
}

/** What the team does with an issue in each status, by the way the API has laid. `nameOf` knows only the agents that are on. */
function tasksOf(path: PathStep[], nameOf: (agentId: string | null) => string | undefined): Record<string, string> {
	const tasks: Record<string, string> = {};
	for (const step of path) {
		if (step.kind === "groom") tasks[step.statusId] = t("The lead writes issues up");
		if (step.kind === "work") {
			const name = nameOf(step.agentId);
			if (name) tasks[step.statusId] = t("{name} takes issues from here", {name});
			if (step.progressId) tasks[step.progressId] ??= t("An agent is at work");
		}
		if (step.kind === "review") tasks[step.statusId] = t("The checker scores the work");
	}
	return tasks;
}

export function StatusesSettings() {
	const ws = useWorkspace();
	const [state, load] = useAutomation(ws.isOwner);
	const automation = state?.automation;
	const tasks = tasksOf(automation?.path ?? [], id => automation?.agents.some(agent => agent.id === id && agent.enabled) ? ws.member(id ?? "")?.name : undefined);
	const reset = () =>
		api
			.resetPath(ws.slug)
			.then(load)
			.catch(cause => failed(cause, t("Could not change the order. Try again.")));
	const update = (status: Status, input: {name?: string; type?: StatusType; position?: number}) =>
		api
			.updateStatus(ws.slug, status.id, input)
			.then(ws.reload)
			.catch(cause => failed(cause, t("Could not change the status.")));

	return (
		<Panel
			title={t("Statuses")}
			note={t("Statuses go on the board from left to right in this order. A workspace always keeps at least one status in each of the groups “{unstarted}”, “{completed}” and “{canceled}”. The status of an agent comes and goes with the agent.", {unstarted: statusTypeNames.unstarted, completed: statusTypeNames.completed, canceled: statusTypeNames.canceled})}
		>
			<ul className={styles.rows} aria-label={t("Statuses")}>
				{ws.statuses.map((status, index) => (
					<li key={status.id} className={styles.rowItem}>
						<span className={styles.rowMain}>
							<StatusIcon type={status.type} step={startedStep(status, ws.statuses)} />
							<span className={own.rowText}>
								{status.agentId ? (
									<span>{status.name}</span>
								) : (
									<NameEditor label={`#${t("Name of status {name}", {name: status.name})}`} value={status.name} maxLength={40} onSave={name => update(status, {name})} />
								)}
								{tasks[status.id] ? <span className={own.quiet}>{tasks[status.id]}</span> : null}
							</span>
						</span>
						<span className={styles.rowActions}>
							<NativeSelect
								aria-label={t("Group of status {name}", {name: status.name})}
								value={status.type}
								disabled={Boolean(status.agentId)}
								onChange={event => void update(status, {type: event.target.value as StatusType})}
							>
								{statusTypeOrder.map(item => (
									<NativeSelectOption key={item} value={item}>
										{statusTypeNames[item]}
									</NativeSelectOption>
								))}
							</NativeSelect>
							<Button
								variant="ghost"
								size="icon"
								aria-label={t("Move status {name} up", {name: status.name})}
								disabled={index === 0}
								onClick={() => void update(status, {position: index - 1})}
							>
								<ArrowUpIcon aria-hidden="true" strokeWidth={1.5} />
							</Button>
							<Button
								variant="ghost"
								size="icon"
								aria-label={t("Move status {name} down", {name: status.name})}
								disabled={index === ws.statuses.length - 1}
								onClick={() => void update(status, {position: index + 1})}
							>
								<ArrowDownIcon aria-hidden="true" strokeWidth={1.5} />
							</Button>
							{status.agentId ? null : <DeleteStatus status={status} task={tasks[status.id]} />}
						</span>
					</li>
				))}
			</ul>
			<NewStatus />
			{automation && !automation.usualPath ? (
				<div className={own.panelHead}>
					<p className={styles.muted}>{t("Agents still go through the statuses the way it was set before.")}</p>
					<Confirm
						trigger={<Button variant="outline" size="sm">{t("Use the usual order")}</Button>}
						title={t("Use the usual order?")}
						description={t("The lead writes up issues of the backlog, each agent takes them from its own status, and finished work goes to the checker or to you. Issues stay where they are.")}
						action={t("Use the usual order")}
						onConfirm={() => void reset()}
					/>
				</div>
			) : null}
		</Panel>
	);
}

export function LabelsSettings() {
	const ws = useWorkspace();
	const id = useId();
	const [name, setName] = useState("");
	const [look, setLook] = useState(defaultLook);

	const update = (label: Label, change: Partial<Label>, fallback: string) =>
		api
			.updateLabel(ws.slug, label.id, change)
			.then(ws.reload)
			.catch(cause => failed(cause, fallback));
	const create = async (event: FormEvent) => {
		event.preventDefault();
		if (!name.trim()) return;
		try {
			await api.createLabel(ws.slug, {name: name.trim(), ...look});
			await ws.reload();
			setName("");
			setLook(defaultLook);
		} catch (cause) {
			failed(cause, t("Could not create the label."));
		}
	};

	return (
		<Panel title={t("Labels")} note={t("Labels are shared by all projects of the workspace.")}>
			{ws.labels.length ? (
				<ul className={styles.rows}>
					{ws.labels.map(label => (
						<li key={label.id} className={styles.rowItem}>
							<span className={styles.rowMain}>
								<LabelLookPicker
									label={t("Color and icon of label {name}", {name: label.name})}
									value={label}
									onChange={change => void update(label, change, t("Could not change the label."))}
								/>
								<NameEditor
									label={`#${t("Name of label {name}", {name: label.name})}`}
									value={label.name}
									maxLength={40}
									onSave={next => update(label, {name: next}, t("Could not rename the label."))}
								/>
							</span>
							<span className={styles.rowActions}>
								<Confirm
									trigger={
										<Button variant="ghost" size="icon" aria-label={t("Delete label {name}", {name: label.name})}>
											<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
										</Button>
									}
									title={t("Delete label “{name}”?", {name: label.name})}
									description={t("The label will be removed from all issues. This cannot be undone.")}
									action={t("Delete label")}
									onConfirm={() =>
										void api
											.deleteLabel(ws.slug, label.id)
											.then(ws.reload)
											.catch(cause => failed(cause, t("Could not delete the label.")))
									}
								/>
							</span>
						</li>
					))}
				</ul>
			) : (
				<p className={styles.muted}>{t("No labels yet.")}</p>
			)}
			<form className={styles.newLabel} onSubmit={create}>
				<LabelLookPicker label={t("Color and icon of the new label")} value={look} onChange={change => setLook({...look, ...change})} />
				<Field>
					<FieldLabel htmlFor={id}>{t("New label")}</FieldLabel>
					<Input id={id} value={name} maxLength={40} placeholder={t("For example, Bug")} onChange={event => setName(event.target.value)} />
				</Field>
				<Button type="submit" variant="outline" disabled={!name.trim()}>
					{t("Add")}
				</Button>
			</form>
		</Panel>
	);
}
