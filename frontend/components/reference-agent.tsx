"use client";

import {useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {FieldError} from "@jourloy/00/ui/field";
import {api, errorText, type ReferenceWorkflow} from "@/lib/api";
import {computerOf, reportOf} from "@/lib/automation";
import {t} from "@/lib/language";
import {canDraw} from "@/lib/models";
import {useAutomation} from "./automation";
import {ModelSelect} from "./model-workflow";
import {AssigneePicker} from "./pickers";
import {StageSetup, useStageUploads} from "./stage";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./videos.module.css";

/** Who draws the references of a project and how. The artist of its 3D models is set apart, in their stages. */
export function ReferenceAgentDialog({
	projectId,
	workflow,
	onClose,
	onSaved,
}: {
	projectId: string;
	workflow: ReferenceWorkflow | null;
	onClose: () => void;
	onSaved: (workflow: ReferenceWorkflow) => void;
}) {
	const ws = useWorkspace();
	const artists = ws.members.filter(canDraw);
	const [draft, setDraft] = useState(() => ({
		assigneeId: (workflow ? workflow.assignee?.id : artists[0]?.id) ?? null,
		model: workflow?.model ?? "",
		instructions: workflow?.instructions ?? "",
		files: workflow?.files ?? [],
	}));
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [automation] = useAutomation();
	const {uploads, attach} = useStageUploads(projectId, (_, file) =>
		setDraft(current => ({...current, files: [...current.files, file]}))
	);
	const {assigneeId, model, instructions, files} = draft;

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			const input = {...draft, files: files.map(file => file.id)};
			onSaved((await api.saveReferenceWorkflow(ws.slug, projectId, input)).workflow);
		} catch (cause) {
			setError(errorText(cause, t("Could not save the settings. Try again.")));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<form className={app.createForm} onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>{t("Reference agent")}</DialogTitle>
						<DialogDescription>
							{t("Draws the references in this section. The agent that draws references for 3D models is set in the model stages.")}
						</DialogDescription>
					</DialogHeader>
					<div>
						<div className={styles.stageHead}>
							<span className={styles.stageName}>{t("Who draws")}</span>
							<AssigneePicker
								members={artists}
								value={assigneeId ? (ws.member(assigneeId) ?? null) : null}
								onChange={next => setDraft(current => ({...current, assigneeId: next, model: ""}))}
								layout="chip"
								title={t("Reference agent")}
								none={t("No agent selected")}
							/>
							{assigneeId ? (
								<ModelSelect
									models={reportOf(automation && computerOf(automation, projectId), assigneeId)?.models ?? []}
									name={t("Reference agent")}
									value={model}
									onChange={next => setDraft(current => ({...current, model: next}))}
								/>
							) : null}
						</div>
						{artists.length ? null : (
							<p className={app.muted}>{t("Only Codex and Antigravity (Gemini) can draw. Connect one of them in the settings.")}</p>
						)}
						<StageSetup
							name={t("References")}
							hint={t("For example: project style, palette, where to find finished drawings as examples")}
							instructions={instructions}
							files={files}
							uploads={uploads}
							onChange={part => setDraft(current => ({...current, ...part}))}
							onAttach={list => list.forEach(file => void attach("reference", file))}
						/>
					</div>
					{workflow ? (
						<p className={app.muted}>
							{t("This applies to all references in this section. If you replace an agent that is already drawing, the new one starts over.")}
						</p>
					) : null}
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							{t("Cancel")}
						</Button>
						<Button type="submit" disabled={busy || uploads.length > 0} aria-busy={busy || undefined}>
							{uploads.length ? t("Uploading files") : t("Save")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
