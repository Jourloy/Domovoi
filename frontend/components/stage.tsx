"use client";

/* What the stages of videos and 3D models have in common: the way through them, and what a project sets up for each. */
import {ChevronDownIcon, DownloadIcon, FileIcon, PaperclipIcon, XIcon} from "lucide-react";
import {useEffect, useRef, useState, type ReactNode} from "react";
import {Button} from "@/components/cast/button";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type StageFile, type User} from "@/lib/api";
import {agentTrouble} from "@/lib/automation";
import {count, fileSize} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {useAutomation} from "./automation";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./videos.module.css";

/** The way through the stages; `current` is the place among them, one past the last when all are done. `faces`: who does each. */
export function StageBar({label, steps, current, faces}: {label: string; steps: string[]; current: number; faces?: ReactNode[]}) {
	return (
		<ol className={styles.stages} aria-label={label}>
			{steps.map((name, place) => (
				<li
					key={name}
					className={place < current ? styles.stageDone : place === current ? styles.stageNow : undefined}
					aria-current={place === current ? "step" : undefined}
				>
					{faces?.[place]}
					{name}
					{place < current ? <span className={app.srOnly}> {t("— done")}</span> : null}
				</li>
			))}
		</ol>
	);
}

/** Where the team of a project is set up, with one of its roles open. */
export const teamLink = (ws: string, projectId: string, roleId?: string) =>
	`/w/${ws}/settings?tab=team&project=${projectId}${roleId ? `&role=${roleId}` : ""}`;

/** What the project says about the stage, and why its agent would not start. */
export function StageNotes({
	instructions,
	files,
	assignee,
	setupSection,
	projectId,
	asks,
	creating,
	onReplace,
}: {
	instructions: string;
	files: StageFile[];
	assignee: User | null;
	/** Where to assign someone when the stage has no assignee. */
	setupSection?: "videos" | "team";
	projectId: string;
	/** The agent has asked something and waits for the answer. */
	asks: boolean;
	/** The stage belongs to the creation of the project, which needs its folder. */
	creating?: boolean;
	/** Opens the choice of another agent for the stage. */
	onReplace?: () => void;
}) {
	const ws = useWorkspace();
	const agent = assignee?.kind === "app" ? assignee : null;
	const [automation] = useAutomation(Boolean(agent));
	const trouble = agent && automation && !asks ? agentTrouble(automation, agent.id, projectId, creating) : null;
	return (
		<>
			{instructions ? <p className={`${styles.stepText} ${styles.instructions}`}>{instructions}</p> : null}
			{files.length ? (
				<ul className={styles.files} aria-label={t("Stage files")}>
					{files.map(file => (
						<li key={file.id}>
							<DownloadIcon aria-hidden="true" size={16} strokeWidth={1.5} />
							<StageFileName file={file} />
						</li>
					))}
				</ul>
			) : null}
			{setupSection === "videos" ? (
				<p className={styles.stepText}>
					{rich("Nobody is responsible for this stage. Open <a>“{name}”</a> and click “{button}”.", {a: text => <Link href={`/w/${ws.slug}/videos?project=${projectId}`}>{text}</Link>, name: t("Videos"), button: t("Set up stages")})}
				</p>
			) : setupSection ? (
				<p className={styles.stepText}>
					{rich("Nobody in the team does this stage. Set up the <a>team of the project</a>.", {a: text => <Link href={teamLink(ws.slug, projectId)}>{text}</Link>})}
				</p>
			) : null}
			{trouble ? (
				<p className={styles.stepText}>
					<strong>{t("The agent will not start yet.")}</strong> {trouble}
					{ws.isOwner ? (
						<>
							{" "}
							<Link href={`/w/${ws.slug}/settings?tab=team`}>{t("Agent settings")}</Link>
						</>
					) : null}
				</p>
			) : null}
			{onReplace && ws.isHuman ? (
				<div>
					<Button variant="outline" size="sm" onClick={onReplace}>
						{assignee || setupSection !== "team" ? t("Replace agent") : t("Choose an agent")}
					</Button>
				</div>
			) : null}
		</>
	);
}

/** The name saves the file; without the storage there is nothing to save. */
function StageFileName({file}: {file: StageFile}) {
	const text = `${file.fileName}, ${fileSize(file.size)}`;
	return file.downloadUrl ? (
		<a href={file.downloadUrl} className={styles.fileName}>
			{text}
		</a>
	) : (
		<span className={styles.fileName}>{text}</span>
	);
}

/** A file on its way to the storage; share is what has been sent, 0 to 1. */
export type StageUpload = {key: string; stage: string; name: string; share: number};

/** Uploads files for the stages of a project, or without one for a role, while the setup is open. */
export function useStageUploads<Stage extends string>(projectId: string | null, onSaved: (stage: Stage, file: StageFile) => void) {
	const ws = useWorkspace();
	const [uploads, setUploads] = useState<StageUpload[]>([]);
	const closed = useRef<AbortController | null>(null);
	useEffect(() => {
		const controller = new AbortController();
		closed.current = controller;
		return () => controller.abort();
	}, []);

	const attach = async (stage: Stage, file: File) => {
		const key = crypto.randomUUID();
		const {signal} = closed.current!;
		setUploads(current => [...current, {key, stage, name: file.name, share: 0}]);
		try {
			const sent = (share: number) =>
				setUploads(current => current.map(item => (item.key === key ? {...item, share} : item)));
			const done = projectId ? api.uploadStageFile(ws.slug, projectId, file, sent, signal) : api.uploadRoleFile(ws.slug, file, sent, signal);
			onSaved(stage, (await done).file);
		} catch (cause) {
			if (signal.aborted) return;
			toast.add({title: `${file.name}: ${errorText(cause, t("could not upload the file. Try again."))}`, type: "error"});
		}
		setUploads(current => current.filter(item => item.key !== key));
	};
	return {uploads, attach};
}

/** The instructions and the files of a stage in the setup of a project, folded under its name. */
export function StageSetup({
	name,
	hint,
	instructions,
	files,
	uploads,
	onChange,
	onAttach,
}: {
	name: string;
	hint: string;
	instructions: string;
	files: StageFile[];
	uploads: StageUpload[];
	onChange: (part: {instructions?: string; files?: StageFile[]}) => void;
	onAttach: (files: File[]) => void;
}) {
	const attached = files.length + uploads.length;
	const filled = [instructions.trim().split("\n")[0], attached ? count(attached, ["file", "files"]) : ""].filter(Boolean);
	return (
		<Collapsible>
			<CollapsibleTrigger className={styles.stageMore}>
				<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				<span>{filled.length ? filled.join(" · ") : t("Add instructions or files")}</span>
			</CollapsibleTrigger>
			<CollapsibleContent>
				<div className={styles.stageBody}>
					<Textarea
						aria-label={t("Instructions for the “{name}” stage", {name})}
						value={instructions}
						rows={3}
						placeholder={hint}
						onChange={event => onChange({instructions: event.target.value})}
					/>
					<StageFiles files={files} uploads={uploads} onChange={next => onChange({files: next})} onAttach={onAttach} />
				</div>
			</CollapsibleContent>
		</Collapsible>
	);
}

/** The files of a setup and the button that adds more. */
export function StageFiles({
	files,
	uploads,
	onChange,
	onAttach,
}: {
	files: StageFile[];
	uploads: StageUpload[];
	onChange: (files: StageFile[]) => void;
	onAttach: (files: File[]) => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<>
			{files.length + uploads.length ? (
				<ul className={styles.files}>
					{files.map(file => (
						<li key={file.id}>
							<FileIcon aria-hidden="true" size={16} strokeWidth={1.5} />
							<StageFileName file={file} />
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								aria-label={t("Remove file {fileName}", {fileName: file.fileName})}
								onClick={() => onChange(files.filter(item => item.id !== file.id))}
							>
								<XIcon aria-hidden="true" strokeWidth={1.5} />
							</Button>
						</li>
					))}
					{uploads.map(upload => (
						<li key={upload.key} aria-busy="true">
							<FileIcon aria-hidden="true" size={16} strokeWidth={1.5} />
							<span className={styles.fileName}>{upload.name}</span>
							<span className={app.muted}>{Math.round(upload.share * 100)}%</span>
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
					onAttach([...(event.target.files ?? [])]);
					event.target.value = "";
				}}
			/>
			<Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
				<PaperclipIcon aria-hidden="true" strokeWidth={1.5} />
				{t("Attach files")}
			</Button>
		</>
	);
}
