"use client";

import {useState, type ReactNode} from "react";
import {Button} from "@/components/cast/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/cast/dialog";
import {FieldError} from "@jourloy/00/ui/field";
import {Link} from "@/components/navigation";
import type {Member} from "@/lib/api";
import {rich, t} from "@/lib/language";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {UserAvatar} from "./icons";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import draft from "./draft-files.module.css";

export const referenceLimit = 10;

type Drafts = ReturnType<typeof useDraftFiles>;

/** The ids the API gave to the files, in the order they were added. */
export const fileIds = (drafts: Drafts) => drafts.files.flatMap(item => (item.id ? [item.id] : []));

function ReferencesDialog({
	title,
	description,
	drafts,
	action,
	busy = false,
	error,
	onUse,
	onClose,
	skip,
	children,
}: {
	title: string;
	description: string;
	drafts: Drafts;
	action: string;
	busy?: boolean;
	error?: string;
	onUse: () => void;
	onClose: () => void;
	/** The button that leaves without files. */
	skip: ReactNode;
	children?: ReactNode;
}) {
	const trouble = drafts.trouble || drafts.limitError || error;
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog} onPaste={drafts.onPaste}>
				<div ref={drafts.zone} className={app.createForm}>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>{description}</DialogDescription>
					</DialogHeader>
					<div className={drafts.dropping ? draft.dropping : undefined}>
						<DraftFiles drafts={drafts} />
					</div>
					<p className={app.muted}>
						{t("Up to {referenceLimit} files of any format. Drop them here or paste them from the clipboard.", {referenceLimit})}
					</p>
					{children}
					{trouble ? <FieldError>{trouble}</FieldError> : null}
					<DialogFooter>
						{skip}
						<Button
							type="button"
							disabled={busy || drafts.uploading || Boolean(drafts.trouble) || !drafts.files.length}
							aria-busy={busy || undefined}
							onClick={onUse}
						>
							{drafts.uploading ? t("Uploading files") : action}
						</Button>
					</DialogFooter>
				</div>
			</DialogContent>
		</Dialog>
	);
}

/** The new project goes without drawn references: own files, an agent after all, or nothing. */
export function NoArtistDialog({
	drafts,
	artists,
	action,
	onArtist,
	onUse,
	onSkip,
	onClose,
}: {
	drafts: Drafts;
	artists: Member[];
	action: string;
	onArtist: (id: string) => void;
	onUse: () => void;
	onSkip: () => void;
	onClose: () => void;
}) {
	const ws = useWorkspace();
	return (
		<ReferencesDialog
			title={t("Project references")}
			description={t("References help agents understand how the project should look. Upload your own or ask an agent to draw them. You can skip this step.")}
			drafts={drafts}
			action={action}
			onUse={onUse}
			onClose={onClose}
			skip={
				<Button type="button" variant="outline" onClick={onSkip}>
					{t("Skip")}
				</Button>
			}
		>
			{artists.length ? (
				<div className={app.stack} role="group" aria-label={t("Ask an agent")}>
					<p className={app.muted}>{t("Or choose an agent to draw the references:")}</p>
					<div className={app.chips}>
						{artists.map(agent => (
							<Button
								key={agent.id}
								type="button"
								variant="outline"
								size="sm"
								onClick={() => onArtist(agent.id)}
							>
								<UserAvatar user={agent} size="sm" />
								{agent.name}
							</Button>
						))}
					</div>
				</div>
			) : (
				<p className={app.muted}>
					{rich("Only Codex and Antigravity can draw. Turn on one of them in the <a>agent settings</a> to have it draw the references.", {a: text => <Link href={`/w/${ws.slug}/settings?tab=team`} target="_blank">{text}</Link>})}
				</p>
			)}
		</ReferencesDialog>
	);
}

/** Own files in place of what the artist drew. */
export function ReplaceReferences({
	identifier,
	busy,
	error,
	onUse,
}: {
	identifier: string;
	busy: boolean;
	error: string;
	onUse: (files: string[]) => void;
}) {
	const [open, setOpen] = useState(false);
	const drafts = useDraftFiles({identifier, enabled: open, maxFiles: referenceLimit});
	return (
		<>
			<Button variant="outline" disabled={busy} onClick={() => setOpen(true)}>
				{t("Upload your own references")}
			</Button>
			{open ? (
				<ReferencesDialog
					title={t("Your own references")}
					description={t("Your files will replace the agent's drawings. Agents will start on the project right away, using the files as a base.")}
					drafts={drafts}
					action={t("Replace and start")}
					busy={busy}
					error={error}
					onUse={() => onUse(fileIds(drafts))}
					onClose={() => setOpen(false)}
					skip={
						<Button type="button" variant="outline" onClick={() => setOpen(false)}>
							{t("Cancel")}
						</Button>
					}
				/>
			) : null}
		</>
	);
}
