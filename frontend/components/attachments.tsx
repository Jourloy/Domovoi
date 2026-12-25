"use client";

import {DownloadIcon} from "lucide-react";
import {createContext, useCallback, useContext, useEffect, useState, type ReactNode} from "react";
import {api, type Attachment} from "@/lib/api";
import {fileSize} from "@/lib/format";
import {t} from "@/lib/language";
import {useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import styles from "./markdown.module.css";

export const ATTACHMENT = "attachment:";

const AttachmentsContext = createContext<Attachment[] | null>(null);
const AddAttachmentContext = createContext<(file: Attachment) => void>(() => {});

export function useAttachments() {
	return useContext(AttachmentsContext);
}

/** Makes a file sent from this page known to the texts at once. */
export function useAddAttachment() {
	return useContext(AddAttachmentContext);
}

/** Gives the texts of an issue its files: they name them as "attachment:<id>". */
export function Attachments({identifier, children}: {identifier: string; children: ReactNode}) {
	const ws = useWorkspace();
	const [files, setFiles] = useState<Attachment[] | null>(null);

	const load = useCallback(
		async (fresh: boolean) => {
			try {
				const {attachments} = await api.attachments(ws.slug, identifier);
				// Each answer signs new links, and a video that plays would start over: the known ones stay.
				setFiles(current => attachments.map(file => (!fresh && current?.find(known => known.id === file.id)) || file));
			} catch {
				// The texts are readable without the files.
				setFiles(current => current ?? []);
			}
		},
		[ws.slug, identifier]
	);
	const refresh = useCallback(() => void load(false), [load]);
	useEffect(refresh, [refresh]);
	useIssuesChanged(refresh, identifier);
	// The links live for 12 hours: a page left open gets new ones before that.
	useEffect(() => {
		const timer = setInterval(() => void load(true), 11 * 3_600_000);
		return () => clearInterval(timer);
	}, [load]);

	const add = useCallback((file: Attachment) => setFiles(current => [...(current ?? []), file]), []);

	return (
		<AddAttachmentContext.Provider value={add}>
			<AttachmentsContext.Provider value={files}>{children}</AttachmentsContext.Provider>
		</AddAttachmentContext.Provider>
	);
}

/** A file where a text names it: a picture, a video or a sound is shown, another file is offered to save. */
export function AttachmentView({id, caption}: {id: string; caption: ReactNode}) {
	const files = useAttachments();
	const file = files?.find(item => item.id === id);
	if (!file?.downloadUrl) {
		return (
			<span className={styles.noFile}>
				{caption}
				{files ? t(" (file unavailable)") : null}
			</span>
		);
	}

	const label = typeof caption === "string" && caption ? caption : file.fileName;
	if (file.url && file.contentType.startsWith("image/")) {
		return (
			<a href={file.url} target="_blank" rel="noopener noreferrer" className={styles.media}>
				{/* eslint-disable-next-line @next/next/no-img-element -- a signed link of the storage */}
				<img src={file.url} alt={label} />
			</a>
		);
	}
	if (file.url && file.contentType.startsWith("video/")) {
		return <video className={styles.media} src={file.url} controls playsInline preload="metadata" aria-label={label} />;
	}
	if (file.url && file.contentType.startsWith("audio/")) {
		return <audio className={styles.media} src={file.url} controls preload="metadata" aria-label={label} />;
	}
	return (
		<a href={file.downloadUrl} className={styles.file}>
			<DownloadIcon aria-hidden="true" strokeWidth={1.5} />
			{caption || file.fileName}, {fileSize(file.size)}
		</a>
	);
}
