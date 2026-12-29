"use client";

import {DownloadIcon, FileIcon, FolderOpenIcon, XIcon} from "lucide-react";
import {useState} from "react";
import {Button} from "@jourloy/00/cast/button";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from "@jourloy/00/cast/dropdown-menu";
import {api, type Attachment} from "@/lib/api";
import {fileSize} from "@/lib/format";
import {t} from "@/lib/language";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {useWorkspace} from "./workspace";
import styles from "./draft-files.module.css";

/** How many the API lets one message have. */
const MOST = 20;

/** The files of a message while it is written down: `chosen` are on the site already, its own and those of issues. */
export function useMessageFiles(saved: Attachment[] = []) {
	const [chosen, setChosen] = useState(saved);
	const drafts = useDraftFiles({identifier: null, enabled: false, maxFiles: MOST - chosen.length});
	return {
		chosen,
		setChosen,
		drafts,
		ids: () => [...chosen.map(file => file.id), ...drafts.files.flatMap(item => item.id ?? [])],
		clear: () => {
			setChosen([]);
			drafts.files.forEach(drafts.remove);
		},
	};
}

export function MessageFilesField({files, contactId}: {files: ReturnType<typeof useMessageFiles>; contactId?: string}) {
	const {chosen, setChosen, drafts} = files;
	return (
		<div className={styles.root}>
			{chosen.length ? (
				<ul className={styles.files} aria-label={t("Files already in Domovoi")}>
					{chosen.map(file => (
						<li key={file.id}>
							<span className={styles.preview}>
								<FileIcon aria-hidden="true" size={16} strokeWidth={1.5} />
							</span>
							<span className={styles.name}>{file.fileName}</span>
							<span className={styles.state}>{fileSize(file.size)}</span>
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								aria-label={t("Remove {name}", {name: file.fileName})}
								onClick={() => setChosen(chosen.filter(item => item.id !== file.id))}
							>
								<XIcon aria-hidden="true" strokeWidth={1.5} />
							</Button>
						</li>
					))}
				</ul>
			) : null}
			<DraftFiles drafts={drafts} />
			{contactId ? (
				<IssueFiles
					key={contactId}
					contactId={contactId}
					onChoose={file => {
						if (!chosen.some(item => item.id === file.id)) setChosen([...chosen, file]);
					}}
				/>
			) : null}
		</div>
	);
}

/** Takes a file out of the issues made for the contact. */
function IssueFiles({contactId, onChoose}: {contactId: string; onChoose: (file: Attachment) => void}) {
	const ws = useWorkspace();
	const [found, setFound] = useState<{issue: string; file: Attachment}[] | "failed" | null>(null);
	const load = async () => {
		try {
			const issues = await api.issues(ws.slug, {contact: contactId});
			const files = await Promise.all(
				issues.map(async ({identifier}) =>
					(await api.attachments(ws.slug, identifier)).attachments.map(file => ({issue: identifier, file}))
				)
			);
			setFound(files.flat());
		} catch {
			setFound("failed");
		}
	};
	return (
		<DropdownMenu onOpenChange={open => (open ? void load() : null)}>
			<DropdownMenuTrigger render={<Button type="button" variant="outline" size="sm" />}>
				<FolderOpenIcon aria-hidden="true" strokeWidth={1.5} />
				{t("Attach from an issue")}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start">
				{found === null || found === "failed" || !found.length ? (
					<DropdownMenuItem disabled>
						{found === null ? t("Loading files") : found === "failed" ? t("Could not load the files") : t("The issues for this client have no files")}
					</DropdownMenuItem>
				) : (
					found.map(({issue, file}) => (
						<DropdownMenuItem key={file.id} onClick={() => onChoose(file)}>
							{issue} · {file.fileName}, {fileSize(file.size)}
						</DropdownMenuItem>
					))
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The files of a written message. They may be a stranger's, so nothing opens by itself. */
export function MessageFileList({files}: {files: Attachment[]}) {
	return (
		<ul className={styles.sent} aria-label={t("Attached files")}>
			{files.map(file => (
				<li key={file.id}>
					<DownloadIcon aria-hidden="true" size={16} strokeWidth={1.5} />
					{file.downloadUrl ? <a href={file.downloadUrl}>{file.fileName}</a> : file.fileName}, {fileSize(file.size)}
				</li>
			))}
		</ul>
	);
}
