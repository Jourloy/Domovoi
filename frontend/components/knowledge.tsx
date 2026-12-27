"use client";

import {FileTextIcon, LinkIcon, PaperclipIcon, PencilIcon, StickyNoteIcon, Trash2Icon} from "lucide-react";
import {useCallback, useEffect, useId, useRef, useState} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {SelectBox} from "@jourloy/00/cast/select";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Spinner} from "@jourloy/00/ui/spinner";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type KnowledgeItem, type KnowledgeUse} from "@/lib/api";
import {knowledgeUses} from "@/lib/articles";
import {fileSize} from "@/lib/format";
import {t} from "@/lib/language";
import {Confirm} from "./confirm";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./articles.module.css";

const icons = {file: FileTextIcon, link: LinkIcon, note: StickyNoteIcon};

const failed = (cause: unknown, fallback: string) => toast.add({title: errorText(cause, fallback), type: "error"});

/** What is being written: a new link or note, or an old one. */
type Draft = {id?: string; kind: "link" | "note"; use: KnowledgeUse; title: string; body: string};

function UseBox({id, name, value, onChange}: {id?: string; name?: string; value: KnowledgeUse; onChange: (use: KnowledgeUse) => void}) {
	return (
		<SelectBox
			id={id}
			size={id ? undefined : "sm"}
			aria-label={name}
			value={value}
			onChange={onChange}
			options={knowledgeUses.map(item => ({value: item.value, label: item.name}))}
		/>
	);
}

/** What agents know about a project before they write: files, pages and notes of its people. */
export function KnowledgeDialog({projectId, onClose}: {projectId: string; onClose: () => void}) {
	const ws = useWorkspace();
	const id = useId();
	const [items, setItems] = useState<KnowledgeItem[] | null>(null);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [busy, setBusy] = useState(false);
	const [uploads, setUploads] = useState<{key: string; name: string; share: number}[]>([]);
	const input = useRef<HTMLInputElement>(null);
	const closed = useRef<AbortController | null>(null);

	useEffect(() => {
		const controller = new AbortController();
		closed.current = controller;
		return () => controller.abort();
	}, []);
	const load = useCallback(async () => {
		try {
			setItems((await api.knowledge(ws.slug, projectId)).items);
		} catch (cause) {
			failed(cause, t("Could not open the knowledge. Try again."));
			onClose();
		}
	}, [ws.slug, projectId, onClose]);
	useEffect(() => {
		void load();
	}, [load]);

	const upload = async (file: File) => {
		const key = crypto.randomUUID();
		const {signal} = closed.current!;
		setUploads(current => [...current, {key, name: file.name, share: 0}]);
		try {
			const sent = (share: number) => setUploads(current => current.map(item => (item.key === key ? {...item, share} : item)));
			setItems((await api.uploadKnowledge(ws.slug, projectId, file, "cite", sent, signal)).items);
		} catch (cause) {
			if (signal.aborted) return;
			toast.add({title: `${file.name}: ${errorText(cause, t("could not upload the file. Try again."))}`, type: "error"});
		}
		setUploads(current => current.filter(item => item.key !== key));
	};
	const save = async ({id: old, kind, ...input}: Draft) => {
		setBusy(true);
		try {
			const saved = old ? await api.updateKnowledge(ws.slug, projectId, old, input) : await api.addKnowledge(ws.slug, projectId, {kind, ...input});
			setItems(saved.items);
			setDraft(null);
		} catch (cause) {
			failed(cause, t("Could not save. Try again."));
		}
		setBusy(false);
	};
	const change = async (item: KnowledgeItem, use: KnowledgeUse) => {
		try {
			setItems((await api.updateKnowledge(ws.slug, projectId, item.id, {use})).items);
		} catch (cause) {
			failed(cause, t("Could not save. Try again."));
		}
	};
	const remove = async (item: KnowledgeItem) => {
		try {
			await api.removeKnowledge(ws.slug, projectId, item.id);
			await load();
		} catch (cause) {
			failed(cause, t("Could not delete. Try again."));
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Knowledge")}</DialogTitle>
					<DialogDescription>{t("Agents read it before they write articles of this project. Files count towards the storage of the workspace.")}</DialogDescription>
				</DialogHeader>
				{draft ? (
					<form
						className={app.createForm}
						noValidate
						onSubmit={event => {
							event.preventDefault();
							void save(draft);
						}}
					>
						<Field>
							<FieldLabel htmlFor={`${id}-title`}>{t("Name")}</FieldLabel>
							<Input id={`${id}-title`} autoFocus maxLength={255} value={draft.title} onChange={event => setDraft({...draft, title: event.target.value})} />
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-body`}>{draft.kind === "link" ? t("Address of the page") : t("Text")}</FieldLabel>
							{draft.kind === "link" ? (
								<Input id={`${id}-body`} type="url" placeholder="https://" value={draft.body} onChange={event => setDraft({...draft, body: event.target.value})} />
							) : (
								<Textarea id={`${id}-body`} rows={8} value={draft.body} onChange={event => setDraft({...draft, body: event.target.value})} />
							)}
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-use`}>{t("How to use it")}</FieldLabel>
							<UseBox id={`${id}-use`} value={draft.use} onChange={use => setDraft({...draft, use})} />
						</Field>
						<p className={app.muted}>{knowledgeUses.find(item => item.value === draft.use)!.about}</p>
						<DialogFooter>
							<Button type="button" variant="outline" onClick={() => setDraft(null)}>{t("Cancel")}</Button>
							<Button type="submit" disabled={busy || !draft.title.trim() || !draft.body.trim()}>{t("Save")}</Button>
						</DialogFooter>
					</form>
				) : (
					<>
						{!items ? (
							<Spinner aria-label={t("Loading")} />
						) : items.length + uploads.length ? (
							<ul className={styles.knowledge}>
								{items.map(item => {
									const Icon = icons[item.kind];
									const {kind} = item;
									const link = kind === "link" ? item.body : item.downloadUrl;
									return (
										<li key={item.id}>
											<Icon aria-hidden="true" size={16} strokeWidth={1.5} />
											<span className={styles.itemName}>
												{link ? <a href={link} target={kind === "link" ? "_blank" : undefined} rel="noopener noreferrer nofollow">{item.title}</a> : item.title}
												{item.size ? <span className={app.muted}> {fileSize(item.size)}</span> : null}
											</span>
											<UseBox name={t("How to use “{title}”", {title: item.title})} value={item.use} onChange={use => void change(item, use)} />
											<span className={styles.itemActions}>
												{kind === "file" ? null : (
													<Button
														variant="ghost"
														size="icon-sm"
														aria-label={t("Edit “{title}”", {title: item.title})}
														onClick={() => setDraft({id: item.id, kind, use: item.use, title: item.title, body: item.body})}
													>
														<PencilIcon aria-hidden="true" strokeWidth={1.5} />
													</Button>
												)}
												<Confirm
													trigger={
														<Button variant="ghost" size="icon-sm" aria-label={t("Delete “{title}”", {title: item.title})}>
															<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
														</Button>
													}
													title={t("Delete “{title}”?", {title: item.title})}
													description={t("Agents will not get it any more. Articles that already cite it stay as they are.")}
													action={t("Delete")}
													onConfirm={() => void remove(item)}
												/>
											</span>
										</li>
									);
								})}
								{uploads.map(item => (
									<li key={item.key} aria-busy="true">
										<FileTextIcon aria-hidden="true" size={16} strokeWidth={1.5} />
										<span className={styles.itemName}>{item.name}</span>
										<span className={app.muted}>{Math.round(item.share * 100)}%</span>
									</li>
								))}
							</ul>
						) : (
							<p className={app.muted}>{t("Nothing yet. Add documents, pages and notes: facts about the product, research of your own, articles whose style you like.")}</p>
						)}
						<dl className={styles.uses}>
							{knowledgeUses.map(item => (
								<div key={item.value}>
									<dt>{item.name}</dt>
									<dd>{item.about}</dd>
								</div>
							))}
						</dl>
						<input
							ref={input}
							type="file"
							multiple
							className={app.srOnly}
							tabIndex={-1}
							aria-hidden="true"
							onChange={event => {
								for (const file of event.target.files ?? []) void upload(file);
								event.target.value = "";
							}}
						/>
						<DialogFooter>
							<Button type="button" variant="outline" onClick={() => setDraft({kind: "note", use: "cite", title: "", body: ""})}>
								<StickyNoteIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Add a note")}
							</Button>
							<Button type="button" variant="outline" onClick={() => setDraft({kind: "link", use: "cite", title: "", body: ""})}>
								<LinkIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Add a page")}
							</Button>
							<Button type="button" onClick={() => input.current?.click()}>
								<PaperclipIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Upload files")}
							</Button>
						</DialogFooter>
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
