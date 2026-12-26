"use client";

import {FileIcon, PaperclipIcon, RotateCwIcon, XIcon} from "lucide-react";
import {useEffect, useEffectEvent, useRef, useState, type ClipboardEvent} from "react";
import {flushSync} from "react-dom";
import {Button} from "@/components/cast/button";
import {api, errorText} from "@/lib/api";
import {fileMarkdown, insertBlocks, namesFile, withIds, withoutFile} from "@/lib/files";
import {fileSize} from "@/lib/format";
import {t} from "@/lib/language";
import {useAddAttachment} from "./attachments";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./draft-files.module.css";

/** A file of a text that is not saved yet: the text names it by `key` until then. */
type DraftFile = {
	key: number;
	file: File;
	/** A picture or a video that browsers show. */
	preview: string | null;
	/** What has been sent, 0 to 1. */
	share: number;
	/** The id the API gave once all of it was there. */
	id: string | null;
	error: string | null;
	upload: AbortController;
};

const SHOWN = /^(image\/(png|jpeg|gif|webp|avif)|video\/(mp4|quicktime|webm))$/;

const hasFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes("Files"));

/**
 * Files upload at once. Issues keep the files named in the text, analyses keep the whole list.
 */
export function useDraftFiles({
	text = "",
	onTextChange,
	identifier,
	enabled = true,
	maxFiles,
}: {
	text?: string;
	onTextChange?: (text: string) => void;
	enabled?: boolean;
	maxFiles?: number;
	/** The issue of the text; `null` for a new one, whose dialog takes what is dropped anywhere on the page. */
	identifier: string | null;
}) {
	const ws = useWorkspace();
	const addAttachment = useAddAttachment();
	const field = useRef<HTMLTextAreaElement>(null);
	/** What takes dropped files on the page of an issue: it has several texts. */
	const zone = useRef<HTMLDivElement & HTMLFormElement>(null);
	const [all, setAll] = useState<DraftFile[]>([]);
	const [dropping, setDropping] = useState(false);
	const [limitError, setLimitError] = useState("");
	const lastKey = useRef(0);
	const files = onTextChange ? all.filter(item => namesFile(text, item.key)) : all;

	const change = (key: number, part: Partial<DraftFile>) =>
		setAll(current => current.map(item => (item.key === key ? {...item, ...part} : item)));

	const send = async ({key, file, upload}: DraftFile) => {
		try {
			const {attachment} = await api.uploadAttachment(
				ws.slug,
				identifier,
				file,
				share => change(key, {share}),
				upload.signal
			);
			addAttachment(attachment);
			change(key, {id: attachment.id});
		} catch (cause) {
			if (!upload.signal.aborted) change(key, {error: errorText(cause, t("The file did not upload."))});
		}
	};

	const attach = (picked: File[]) => {
		if (!picked.length) return;
		if (maxFiles && files.length + picked.length > maxFiles) {
			setLimitError(t("You can attach up to {n} file. The new files were not added.|You can attach up to {n} files. The new files were not added.", {n: maxFiles}));
			return;
		}
		setLimitError("");
		const added = picked.map(
			(file): DraftFile => ({
				key: ++lastKey.current,
				file,
				preview: SHOWN.test(file.type) ? URL.createObjectURL(file) : null,
				share: 0,
				id: null,
				error: null,
				upload: new AbortController(),
			})
		);
		if (!onTextChange) {
			setAll(current => [...current, ...added]);
			added.forEach(item => void send(item));
			return;
		}
		const {selectionStart = text.length, selectionEnd = text.length} = field.current ?? {};
		const blocks = added.map(({key, file}) => fileMarkdown(key, file.name, file.type));
		const next = insertBlocks(text, selectionStart, selectionEnd, blocks);
		flushSync(() => {
			setAll(current => [...current, ...added]);
			onTextChange(next.text);
		});
		field.current?.focus();
		field.current?.setSelectionRange(next.caret, next.caret);
		added.forEach(item => void send(item));
	};

	const retry = (item: DraftFile) => {
		change(item.key, {error: null, share: 0});
		void send(item);
	};

	const remove = ({key, upload, preview}: DraftFile) => {
		upload.abort();
		setLimitError("");
		if (onTextChange) return onTextChange(withoutFile(text, key));
		if (preview) URL.revokeObjectURL(preview);
		setAll(current => current.filter(item => item.key !== key));
	};

	const onPaste = (event: ClipboardEvent) => {
		const {files: pasted, types} = event.clipboardData;
		// Office programs add a picture of the copied text: the text itself is what is wanted.
		if (!pasted.length || (types.includes("text/plain") && types.includes("text/html"))) return;
		event.preventDefault();
		attach([...pasted]);
	};

	// Listens to the whole page: a file dropped past the field would open in place of the unfinished text.
	const onDrag = useEffectEvent((event: DragEvent) => {
		if (!hasFiles(event)) return;
		event.preventDefault();
		const here = !identifier || Boolean(zone.current?.contains(event.target as Node));
		setDropping(here && event.type === "dragover");
		if (here && event.type === "drop") attach([...event.dataTransfer!.files]);
	});
	useEffect(() => {
		if (!enabled) return;
		const listener = (event: DragEvent) => onDrag(event);
		const onLeave = (event: DragEvent) => {
			if (!event.relatedTarget) setDropping(false);
		};
		window.addEventListener("dragover", listener);
		window.addEventListener("drop", listener);
		window.addEventListener("dragleave", onLeave);
		return () => {
			window.removeEventListener("dragover", listener);
			window.removeEventListener("drop", listener);
			window.removeEventListener("dragleave", onLeave);
		};
	}, [enabled]);

	const latest = useRef(all);
	useEffect(() => {
		latest.current = all;
	}, [all]);
	useEffect(
		() => () => {
			for (const {upload, preview} of latest.current) {
				upload.abort();
				if (preview) URL.revokeObjectURL(preview);
			}
		},
		[]
	);

	const failed = files.find(item => item.error);

	return {
		field,
		zone,
		files,
		limitError,
		attach,
		retry,
		remove,
		onPaste,
		dropping,
		uploading: files.some(item => !item.id && !item.error),
		/** Why the text cannot be saved yet. */
		trouble: failed ? t("{name} did not upload. Upload it again or remove it.", {name: failed.file.name}) : null,
		/** The text with the ids of its files, for the API. */
		finalText: () => withIds(text, new Map(files.flatMap(item => (item.id ? [[item.key, item.id]] : [])))),
	};
}

/** The files the text names, and the button that adds more. */
export function DraftFiles({drafts}: {drafts: ReturnType<typeof useDraftFiles>}) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<div className={styles.root}>
			{drafts.files.length ? (
				<ul className={styles.files} aria-label={t("Attached files")}>
					{drafts.files.map(item => (
						<li key={item.key} aria-busy={(!item.id && !item.error) || undefined}>
							<Preview item={item} />
							<span className={styles.name}>
								{item.file.name}
								{item.error ? (
									<span className={styles.error} role="alert">
										{item.error}
									</span>
								) : null}
							</span>
							{item.error ? (
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									aria-label={t("Upload {name} again", {name: item.file.name})}
									onClick={() => drafts.retry(item)}
								>
									<RotateCwIcon aria-hidden="true" strokeWidth={1.5} />
								</Button>
							) : (
								<span className={styles.state}>{item.id ? fileSize(item.file.size) : `${Math.round(item.share * 100)}%`}</span>
							)}
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								aria-label={t("Remove {name}", {name: item.file.name})}
								onClick={() => drafts.remove(item)}
							>
								<XIcon aria-hidden="true" strokeWidth={1.5} />
							</Button>
						</li>
					))}
				</ul>
			) : null}
			<input
				ref={input}
				type="file"
				multiple
				className={app.srOnly}
				tabIndex={-1}
				aria-hidden="true"
				onChange={event => {
					drafts.attach([...(event.target.files ?? [])]);
					event.target.value = "";
				}}
			/>
			<Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
				<PaperclipIcon aria-hidden="true" strokeWidth={1.5} />
				{t("Attach files")}
			</Button>
		</div>
	);
}

function Preview({item: {file, preview}}: {item: DraftFile}) {
	if (!preview) {
		return (
			<span className={styles.preview}>
				<FileIcon aria-hidden="true" size={16} strokeWidth={1.5} />
			</span>
		);
	}
	return file.type.startsWith("video/") ? (
		<video className={styles.preview} src={preview} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} />
	) : (
		// eslint-disable-next-line @next/next/no-img-element -- a file of this browser, not of the site
		<img className={styles.preview} src={preview} alt="" />
	);
}
