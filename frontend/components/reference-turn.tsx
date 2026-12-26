"use client";

import {useId, useState, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger} from "@/components/cast/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Textarea} from "@jourloy/00/ui/textarea";
import {api, errorText, type Model, type ReferenceTarget, type TeamRole} from "@/lib/api";
import {statusesFor} from "@/lib/format";
import {issueNames} from "@/lib/issues";
import {t} from "@/lib/language";
import {assetList} from "@/lib/models";
import {makerOf} from "@/lib/roles";
import {AssetFields} from "./asset-fields";
import {announceIssuesChanged, firstStatus} from "./create-issue";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {PerformerField} from "./performer";
import {StatusPicker} from "./pickers";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import draft from "./draft-files.module.css";

const targets: Record<ReferenceTarget, {about: string; label: string; placeholder: string; missing?: string; action: string}> = {
	task: {
		get about() { return t("The drawings and their description become part of the issue, and the agent sees them with your task."); },
		get label() { return t("What to do"); },
		get placeholder() { return t("For example, put this barrel in the yard and add a sound when it is hit."); },
		get missing() { return t("Describe what to do with the reference."); },
		get action() { return t("Turn into an issue"); },
	},
	model: {
		get about() { return t("An agent will start building a model from these drawings."); },
		get label() { return t("Anything else to consider"); },
		get placeholder() { return t("For example, the lid should open. You can leave this empty."); },
		get action() { return t("Turn into a 3D model"); },
	},
	set: {
		get about() { return t("An agent will put together a set in the style of the reference. A separate agent will build each model."); },
		get label() { return t("Anything else to consider"); },
		get placeholder() { return t("For example, where the objects will stand. You can leave this empty."); },
		get action() { return t("Turn into a set"); },
	},
	animation: {
		get about() { return t("An agent will find the model in the project and show you a picture of it. It will see the reference with your description of the motion."); },
		get label() { return t("Model and motion"); },
		get placeholder() { return t("For example, the barrel from the yard rolls and stops at the wall. The motion lasts two seconds."); },
		get missing() { return t("Describe which model to find and how it should move."); },
		get action() { return t("Turn into an animation"); },
	},
};

/** Accepted references go on as something to do: the number, the files and the discussion stay. */
export function ReferenceTurn({model, team, onTurned}: {model: Model; team: TeamRole[]; onTurned: () => Promise<void>}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={<Button size="sm" />}>{t("Turn into")}</DialogTrigger>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<TurnForm model={model} team={team} onClose={() => setOpen(false)} onTurned={onTurned} />
			</DialogContent>
		</Dialog>
	);
}

function TurnForm({model, team, onClose, onTurned}: {model: Model; team: TeamRole[]; onClose: () => void; onTurned: () => Promise<void>}) {
	const ws = useWorkspace();
	const id = useId();
	const [into, setInto] = useState<ReferenceTarget>("task");
	const [text, setText] = useState("");
	const [statusId, setStatusId] = useState<string | undefined>();
	const [assets, setAssets] = useState({assetCount: 4, text: ""});
	const [performerId, setPerformerId] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const drafts = useDraftFiles({text, onTextChange: setText, identifier: model.identifier});
	const {about, label, placeholder, missing, action} = targets[into];
	const statuses = statusesFor(ws.statuses, ws.projects.find(item => item.id === model.project.id));
	const status = statuses.find(item => item.id === statusId) ?? firstStatus(statuses);
	const order = assetList(assets.text, assets.assetCount);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const trouble = drafts.trouble ?? (missing && !text.trim() ? missing : null) ?? (into === "set" ? order.error : null) ??
			(into !== "task" && !performerId && !makerOf(team, into) ? t("Choose who makes it.") : null);
		setError(trouble);
		if (trouble || drafts.uploading) return;
		setBusy(true);
		try {
			await api.turnReference(ws.slug, model.identifier, {
				into,
				description: drafts.finalText().trim(),
				...(into === "task" && {statusId: status?.id}),
				...(into !== "task" && performerId && {performerId}),
				...(into === "set" && {assetCount: assets.assetCount, requestedAssets: order.requestedAssets}),
			});
		} catch (cause) {
			setError(errorText(cause, t("Could not turn the reference into something else. Try again.")));
			setBusy(false);
			return;
		}
		onClose();
		announceIssuesChanged();
		await onTurned();
	};

	return (
		<form ref={drafts.zone} className={app.createForm} noValidate onPaste={drafts.onPaste} onSubmit={submit}>
			<DialogHeader>
				<DialogTitle>{t("Turn the reference into something else")}</DialogTitle>
				<DialogDescription>{t("{about} The number, files and discussion will stay.", {about})}</DialogDescription>
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor={`${id}-into`}>{t("Turn into")}</FieldLabel>
				<NativeSelect
					id={`${id}-into`}
					value={into}
					disabled={busy}
					onChange={event => {
						setInto(event.target.value as ReferenceTarget);
						setError(null);
					}}
				>
					{(Object.keys(targets) as ReferenceTarget[]).map(key => (
						<NativeSelectOption key={key} value={key}>{issueNames[key]}</NativeSelectOption>
					))}
				</NativeSelect>
			</Field>
			<Field>
				<FieldLabel htmlFor={id}>{label}</FieldLabel>
				<Textarea
					ref={drafts.field}
					id={id}
					className={drafts.dropping ? draft.dropping : undefined}
					value={text}
					rows={5}
					placeholder={placeholder}
					disabled={busy}
					onChange={event => setText(event.target.value)}
				/>
				<DraftFiles drafts={drafts} />
			</Field>
			{into === "task" && status ? (
				<>
					<div className={app.chips} role="group" aria-label={t("Issue properties")}>
						<StatusPicker statuses={statuses} value={status} onChange={next => setStatusId(next.id)} layout="chip" />
					</div>
					<p className={app.muted}>
						{t("For an agent to take the issue, choose the agent's status. The issue cannot be turned back into a reference.{part}", {part: model.versions.filter(version => version.stage === "references").length > 1
							? t(" The issue gets the accepted version. Descriptions of earlier versions will be deleted.")
							: null})}
					</p>
				</>
			) : null}
			{into === "task" ? null : <PerformerField kind={into} team={team} value={performerId} disabled={busy} onChange={setPerformerId} />}
			{into === "set" ? <AssetFields value={assets} disabled={busy} onChange={setAssets} /> : null}
			{error ? <FieldError>{error}</FieldError> : null}
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onClose}>
					{t("Cancel")}
				</Button>
				<Button type="submit" disabled={busy || drafts.uploading} aria-busy={busy || undefined}>
					{drafts.uploading ? t("Uploading files") : action}
				</Button>
			</DialogFooter>
		</form>
	);
}
