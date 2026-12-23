"use client";

import {useRouter} from "next/navigation";
import {useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger} from "@jourloy/00/ui/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Textarea} from "@jourloy/00/ui/textarea";
import {api, errorText, type Model} from "@/lib/api";
import {announceIssuesChanged} from "./create-issue";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import draft from "./draft-files.module.css";

/** The assets of a finished set once more in another look: a new set that starts with its own reference. */
export function SetVariant({model}: {model: Model}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={<Button size="sm" />}>Create variant</DialogTrigger>
			<DialogContent closeLabel="Close" className={app.createDialog}>
				<VariantForm model={model} onClose={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

function VariantForm({model, onClose}: {model: Model; onClose: () => void}) {
	const ws = useWorkspace();
	const router = useRouter();
	const id = useId();
	const [title, setTitle] = useState(`${model.title.slice(0, 240)} — variant`);
	const [description, setDescription] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const drafts = useDraftFiles({text: description, onTextChange: setDescription, identifier: null});

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const trouble = drafts.trouble ?? (!title.trim() ? "Enter a title." : !description.trim() ? "Describe the variant." : null);
		setError(trouble);
		if (trouble || drafts.uploading) return;
		setBusy(true);
		try {
			const variant = await api.createVariant(ws.slug, model.identifier, {title: title.trim(), description: drafts.finalText()});
			announceIssuesChanged();
			router.push(`/w/${ws.slug}/model/${variant.model.identifier}`);
		} catch (cause) {
			setError(errorText(cause, "Could not create the variant. Try again."));
			setBusy(false);
		}
	};

	return (
		<form ref={drafts.zone} className={app.createForm} noValidate onPaste={drafts.onPaste} onSubmit={submit}>
			<DialogHeader>
				<DialogTitle>Set variant</DialogTitle>
				<DialogDescription>
					The agent draws a new shared reference. Once you accept it, work starts over on every model of the set in the new look.
					The original set does not change.
				</DialogDescription>
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor={`${id}-title`}>Title</FieldLabel>
				<Input id={`${id}-title`} value={title} maxLength={255} disabled={busy} onChange={event => setTitle(event.target.value)} />
			</Field>
			<Field>
				<FieldLabel htmlFor={id}>What the variant should look like</FieldLabel>
				<Textarea
					ref={drafts.field}
					autoFocus
					id={id}
					className={drafts.dropping ? draft.dropping : undefined}
					value={description}
					rows={6}
					placeholder="For example, the same items in winter: snow on top, frost on metal, cold colors. You can attach images."
					disabled={busy}
					onChange={event => setDescription(event.target.value)}
				/>
				<DraftFiles drafts={drafts} />
			</Field>
			{error ? <FieldError>{error}</FieldError> : null}
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onClose}>
					Cancel
				</Button>
				<Button type="submit" disabled={busy || drafts.uploading} aria-busy={busy || undefined}>
					{drafts.uploading ? "Uploading files" : "Send to references"}
				</Button>
			</DialogFooter>
		</form>
	);
}
