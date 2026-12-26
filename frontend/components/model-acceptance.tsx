"use client";

import {useState, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {FieldError} from "@jourloy/00/ui/field";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type AutoAccept, type TeamRole} from "@/lib/api";
import {t} from "@/lib/language";
import {inputOfRole, modelsAcceptedBy, skilled} from "@/lib/roles";
import {Acceptance} from "./acceptance";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./videos.module.css";

/** Who accepts finished models of the project, next to them. It is the same setting as in the role of the modeler. */
export function ModelAcceptance({team, projectId, onSaved}: {team: TeamRole[]; projectId: string; onSaved: () => Promise<void>}) {
	const ws = useWorkspace();
	const [open, setOpen] = useState(false);
	const role = skilled(team, "modeller");
	if (!role) return null;
	const by = modelsAcceptedBy(team);
	return (
		<div className={styles.acceptWaiting}>
			<p>
				{by === "you"
					? t("You accept every finished model before it is saved in the project.")
					: by === "checker"
						? t("The checker accepts finished models by their scores, without you.")
						: t("Finished models are saved in the project without your review.")}
			</p>
			{ws.isOwner ? (
				<Button variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>
					{t("Choose who accepts")}
				</Button>
			) : null}
			{open ? (
				<AcceptanceDialog
					role={role}
					checked={Boolean(skilled(team, "checker"))}
					projectId={projectId}
					onSaved={onSaved}
					onClose={() => setOpen(false)}
				/>
			) : null}
		</div>
	);
}

function AcceptanceDialog({role, checked, projectId, onSaved, onClose}: {
	role: TeamRole;
	checked: boolean;
	projectId: string;
	onSaved: () => Promise<void>;
	onClose: () => void;
}) {
	const ws = useWorkspace();
	/** `undefined`: what is typed is no threshold. */
	const [value, setValue] = useState<AutoAccept | null | undefined>(role.autoAccept);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (value === undefined) return;
		setBusy(true);
		setError(null);
		const input = {...inputOfRole(role), autoAccept: value};
		try {
			// A role of the workspace stays as it is for the other projects: this one gets its own version.
			if (role.projectId) await api.saveRole(ws.slug, role.id, input);
			else await api.createRole(ws.slug, {...input, files: [], projectId, baseId: role.id});
			await onSaved();
			toast.add({title: t("Saved")});
			onClose();
		} catch (cause) {
			setError(errorText(cause, t("Could not save the setting.")));
			setBusy(false);
		}
	};
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel={t("Close")}>
				<form className={app.createForm} onSubmit={event => void submit(event)}>
					<DialogHeader>
						<DialogTitle>{t("Who accepts finished models")}</DialogTitle>
						<DialogDescription>{t("This applies to all models of this project, those in sets too. Other projects stay as they are.")}</DialogDescription>
					</DialogHeader>
					<Acceptance skill="modeller" checked={checked} value={role.autoAccept} onChange={setValue} />
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" disabled={busy} onClick={onClose}>
							{t("Cancel")}
						</Button>
						<Button type="submit" disabled={busy || value === undefined} aria-busy={busy || undefined}>
							{t("Save")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
