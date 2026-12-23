"use client";

import {useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger} from "@jourloy/00/ui/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Textarea} from "@jourloy/00/ui/textarea";
import {api, errorText, type Model, type ReferenceTarget} from "@/lib/api";
import {issueNames} from "@/lib/issues";
import {assetList} from "@/lib/models";
import {AssetFields} from "./asset-fields";
import {announceIssuesChanged, firstStatus} from "./create-issue";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {StatusPicker} from "./pickers";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import draft from "./draft-files.module.css";

const targets: Record<ReferenceTarget, {about: string; label: string; placeholder: string; missing?: string; action: string}> = {
	task: {
		about: "The drawings and their description become part of the issue, and the agent sees them with your task.",
		label: "What to do",
		placeholder: "For example, put this barrel in the yard and add a sound when it is hit.",
		missing: "Describe what to do with the reference.",
		action: "Turn into an issue",
	},
	model: {
		about: "An agent will start building a model from these drawings.",
		label: "Anything else to consider",
		placeholder: "For example, the lid should open. You can leave this empty.",
		action: "Turn into a 3D model",
	},
	set: {
		about: "An agent will put together a set in the style of the reference. A separate agent will build each model.",
		label: "Anything else to consider",
		placeholder: "For example, where the objects will stand. You can leave this empty.",
		action: "Turn into a set",
	},
	animation: {
		about: "An agent will find the model in the project and show you a picture of it. It will see the reference with your description of the motion.",
		label: "Model and motion",
		placeholder: "For example, the barrel from the yard rolls and stops at the wall. The motion lasts two seconds.",
		missing: "Describe which model to find and how it should move.",
		action: "Turn into an animation",
	},
};

/** Accepted references go on as something to do: the number, the files and the discussion stay. */
export function ReferenceTurn({model, onTurned}: {model: Model; onTurned: () => Promise<void>}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={<Button size="sm" />}>Turn into</DialogTrigger>
			<DialogContent closeLabel="Close" className={app.createDialog}>
				<TurnForm model={model} onClose={() => setOpen(false)} onTurned={onTurned} />
			</DialogContent>
		</Dialog>
	);
}

function TurnForm({model, onClose, onTurned}: {model: Model; onClose: () => void; onTurned: () => Promise<void>}) {
	const ws = useWorkspace();
	const id = useId();
	const [into, setInto] = useState<ReferenceTarget>("task");
	const [text, setText] = useState("");
	const [statusId, setStatusId] = useState<string | undefined>();
	const [assets, setAssets] = useState({assetCount: 4, text: ""});
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const drafts = useDraftFiles({text, onTextChange: setText, identifier: model.identifier});
	const {about, label, placeholder, missing, action} = targets[into];
	const status = ws.statuses.find(item => item.id === statusId) ?? firstStatus(ws.statuses);
	const order = assetList(assets.text, assets.assetCount);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const trouble = drafts.trouble ?? (missing && !text.trim() ? missing : null) ?? (into === "set" ? order.error : null);
		setError(trouble);
		if (trouble || drafts.uploading) return;
		setBusy(true);
		try {
			await api.turnReference(ws.slug, model.identifier, {
				into,
				description: drafts.finalText().trim(),
				...(into === "task" && {statusId: status?.id}),
				...(into === "set" && {assetCount: assets.assetCount, requestedAssets: order.requestedAssets}),
			});
		} catch (cause) {
			setError(errorText(cause, "Could not turn the reference into something else. Try again."));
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
				<DialogTitle>Turn the reference into something else</DialogTitle>
				<DialogDescription>{about} The number, files and discussion will stay.</DialogDescription>
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor={`${id}-into`}>Turn into</FieldLabel>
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
					<div className={app.chips} role="group" aria-label="Issue properties">
						<StatusPicker statuses={ws.statuses} value={status} onChange={next => setStatusId(next.id)} layout="chip" />
					</div>
					<p className={app.muted}>
						For an agent to take the issue, choose the agent's status. The issue cannot be turned back into a reference.
						{model.versions.filter(version => version.stage === "references").length > 1
							? " The issue gets the accepted version. Descriptions of earlier versions will be deleted."
							: null}
					</p>
				</>
			) : null}
			{into === "set" ? <AssetFields value={assets} disabled={busy} onChange={setAssets} /> : null}
			{error ? <FieldError>{error}</FieldError> : null}
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onClose}>
					Cancel
				</Button>
				<Button type="submit" disabled={busy || drafts.uploading} aria-busy={busy || undefined}>
					{drafts.uploading ? "Uploading files" : action}
				</Button>
			</DialogFooter>
		</form>
	);
}
