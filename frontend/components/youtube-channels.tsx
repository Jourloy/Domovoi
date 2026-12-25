"use client";

import {useSearchParams} from "next/navigation";
import {useCallback, useEffect, useId, useState} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type ChannelList, type YoutubeChannel, type YoutubeSelection, type YoutubeUpload} from "@/lib/api";
import {formatDateTime} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {Confirm} from "./confirm";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./videos.module.css";

export function channelLabel(channel: YoutubeChannel) {
	return [channel.name, channel.language].filter(Boolean).join(" · ");
}

export function useYoutubeChannels() {
	const {slug} = useWorkspace();
	const [state, setState] = useState<ChannelList | null>(null);
	const [failed, setFailed] = useState(false);
	const reload = useCallback(async () => {
		try {
			setState(await api.youtubeChannels(slug));
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, [slug]);
	useEffect(() => {
		void reload();
	}, [reload]);
	useIssuesChanged(reload);
	return {state, reload, failed};
}

function ChannelProject({value, onChange, mode = false, disabled}: {
	value: string;
	onChange: (id: string) => void;
	mode?: boolean;
	disabled?: boolean;
}) {
	const ws = useWorkspace();
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>{mode ? t("Sync") : t("Project")}</FieldLabel>
			<NativeSelect id={id} disabled={disabled} value={value} onChange={event => onChange(event.target.value)}>
				{mode ? <NativeSelectOption value="">{t("Choose videos by hand")}</NativeSelectOption> : null}
				{ws.projects.map(project => (
					<NativeSelectOption key={project.id} value={project.id}>
						{mode ? t("All videos · {name}", {name: project.name}) : project.name}
					</NativeSelectOption>
				))}
			</NativeSelect>
		</Field>
	);
}

export function YoutubeChannels() {
	const ws = useWorkspace();
	const {state, reload, failed} = useYoutubeChannels();
	const requested = useSearchParams().get("project");
	const [projectId, setProjectId] = useState(
		ws.projects.find(project => project.id === requested)?.id ?? (ws.projects.length === 1 ? ws.projects[0].id : "")
	);
	const [busy, setBusy] = useState(false);
	const start = async () => {
		setBusy(true);
		try {
			const {url, state} = await api.youtubeStart(ws.slug, projectId || null);
			sessionStorage.setItem("domovoi:youtube:" + state, ws.slug);
			window.location.assign(url);
		} catch (cause) {
			toast.add({type: "error", title: errorText(cause, t("Could not open Google."))});
			setBusy(false);
		}
	};
	return (
		<section className={app.form}>
			<h2 className={app.h2}>{t("YouTube channels")}</h2>
			<p className={app.muted}>
				{t("Connect a whole channel to one project, or choose videos for each project by hand. Published videos go to analytics, scheduled ones to the calendar. Members see titles, links and release dates. Only you see YouTube statistics. Domovoi has read-only access.")}
			</p>
			{failed ? (
				<Button variant="outline" onClick={() => void reload()}>
					{t("Load the channels again")}
				</Button>
			) : null}
			{state?.configured ? (
				ws.projects.length ? (
					<div className={app.inline}>
						<ChannelProject mode value={projectId} onChange={setProjectId} />
						<Button disabled={busy} onClick={() => void start()}>
							{t("Connect channel")}
						</Button>
					</div>
				) : (
					<p className={app.muted}>{rich("First, <a>create a project</a>.", {a: text => <Link href={`/w/${ws.slug}/projects`}>{text}</Link>})}</p>
				)
			) : state ? (
				<p className={app.muted}>{t("The YouTube connection is not set up on this server yet.")}</p>
			) : null}
			{state?.channels.map(channel => (
				<Channel key={channel.id} channel={channel} reload={reload} />
			))}
		</section>
	);
}

function Channel({channel, reload}: {channel: YoutubeChannel; reload: () => Promise<void>}) {
	const {slug, projects} = useWorkspace();
	const [projectId, setProjectId] = useState(channel.projectId ?? "");
	const project = projects.find(item => item.id === channel.projectId);
	const projectChanged = projectId !== (channel.projectId ?? "");
	const [language, setLanguage] = useState(channel.language);
	const [selecting, setSelecting] = useState(false);
	const [busy, setBusy] = useState(false);
	const run = async (change: () => Promise<void>, message: string) => {
		setBusy(true);
		try {
			await change();
			await reload();
			toast.add({title: message});
		} catch (cause) {
			toast.add({type: "error", title: errorText(cause, t("Could not update the channel."))});
		} finally {
			setBusy(false);
		}
	};
	return (
		<div className={app.form}>
			<a
				className={app.rowName}
				href={"https://www.youtube.com/channel/" + encodeURIComponent(channel.externalId)}
				target="_blank"
				rel="noopener noreferrer"
			>
				{channel.name}
			</a>
			<p className={app.muted}>
				{channel.error || (channel.collectedAt ? t("Updated {dateTime}", {dateTime: formatDateTime(channel.collectedAt)}) : t("Loading videos…"))}
			</p>
			{project ? (
				<Link href={`/w/${slug}/videos?project=${project.id}`}>{t("Videos of project “{name}”", {name: project.name})}</Link>
			) : (
				<p className={app.muted}>{t("Shared channel. You can add new videos to projects by hand.")}</p>
			)}
			{channel.mine ? (
				<>
					<form
						className={app.inline}
						onSubmit={event => {
							event.preventDefault();
							void run(
								() => api.youtubeEdit(slug, channel.id, language, projectChanged ? projectId || null : undefined),
								t("Channel settings saved")
							);
						}}
					>
						<ChannelProject mode value={projectId} onChange={setProjectId} />
						<Field>
							<FieldLabel htmlFor={channel.id}>{t("Channel language")}</FieldLabel>
							<Input
								id={channel.id}
								maxLength={40}
								value={language}
								onChange={event => setLanguage(event.target.value)}
								placeholder={t("For example, English")}
							/>
						</Field>
						{projectChanged ? (
							<p className={app.muted}>
								{projectId ? t("Videos already added will stay in place. All free videos from the archive and new uploads will go to the selected project.") : t("Videos already added will stay in place. After you save, you can remove extra videos and choose others.")}
							</p>
						) : null}
						<Button type="submit" disabled={busy || (language.trim() === channel.language && !projectChanged)}>
							{t("Save")}
						</Button>
					</form>
					{selecting ? <SelectUploads channel={channel} onClose={() => setSelecting(false)} /> : null}
					<div className={app.rowMain} style={{flexWrap: "wrap", flex: "none"}}>
						<Button size="sm" variant="outline" disabled={busy || projectChanged || !projects.length} onClick={() => setSelecting(true)}>
							{t("Choose videos")}
						</Button>
						<Button
							size="sm"
							variant="outline"
							disabled={busy}
							onClick={() => void run(() => api.youtubeSync(slug, channel.id), t("Updating the channel"))}
						>
							{t("Update")}
						</Button>
						<Confirm
							trigger={
								<Button size="sm" variant="ghost" disabled={busy}>
									{t("Disconnect")}
								</Button>
							}
							title={t("Disconnect “{name}”?", {name: channel.name})}
							description={t("Domovoi will delete the key, the list of videos and the YouTube statistics. Links and publication marks in the videos will stay.")}
							action={t("Disconnect")}
							onConfirm={() => void run(() => api.youtubeDisconnect(slug, channel.id), t("Channel disconnected"))}
						/>
					</div>
				</>
			) : null}
		</div>
	);
}

function SelectUploads({channel, onClose}: {channel: YoutubeChannel; onClose: () => void}) {
	const {projects} = useWorkspace();
	const requested = useSearchParams().get("project");
	const [projectId, setProjectId] = useState(channel.projectId ?? projects.find(item => item.id === requested)?.id ?? projects[0].id);
	return (
		<Dialog open onOpenChange={open => (open ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<DialogHeader>
					<DialogTitle>{t("Videos of the channel “{name}”", {name: channel.name})}</DialogTitle>
					<DialogDescription>
						{t("Select the videos you need or clear the ones you do not. Videos in progress and in other projects are hidden.")}
					</DialogDescription>
				</DialogHeader>
				<SelectionList key={projectId} channel={channel} projectId={projectId} onProject={setProjectId} onClose={onClose} />
			</DialogContent>
		</Dialog>
	);
}

function SelectionList({channel, projectId, onProject, onClose}: {
	channel: YoutubeChannel;
	projectId: string;
	onProject: (id: string) => void;
	onClose: () => void;
}) {
	const {slug, projects} = useWorkspace();
	const [uploads, setUploads] = useState<YoutubeSelection[] | null>(null);
	const [changed, setChanged] = useState(() => new Set<string>());
	const editing = changed.size > 0;
	const [query, setQuery] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		if (editing) return;
		let active = true;
		api.youtubeSelection(slug, channel.id, projectId).then(
			result => {
				if (!active) return;
				setUploads(result.uploads);
				setError("");
			},
			cause => { if (active) setError(errorText(cause, t("Could not load the videos."))); }
		);
		return () => { active = false; };
	}, [slug, channel.id, projectId, channel.collectedAt, editing]);
	const items = uploads ?? [];
	const search = query.trim().toLowerCase();
	const shown = items.filter(item => item.title.toLowerCase().includes(search) || item.id.toLowerCase().includes(search));
	const selected = (item: YoutubeSelection) => item.selected !== changed.has(item.id);
	const toggle = (rows: YoutubeSelection[], checked: boolean) => {
		const next = new Set(changed);
		for (const item of rows) {
			if (item.selected === checked) next.delete(item.id);
			else next.add(item.id);
		}
		setChanged(next);
	};
	const add = items.filter(item => changed.has(item.id) && !item.selected).map(item => item.id);
	const remove = items.filter(item => changed.has(item.id) && item.selected).map(item => item.id);
	const save = async () => {
		setBusy(true);
		try {
			await api.saveYoutubeSelection(slug, channel.id, {projectId, add, remove});
			announceIssuesChanged();
			toast.add({title: t("Video list updated")});
			onClose();
		} catch (cause) {
			setError(errorText(cause, t("Could not save the selection.")));
			setBusy(false);
		}
	};
	const project = projects.find(item => item.id === projectId);
	const all = shown.every(selected);
	return (
		<div className={app.createForm}>
			<ChannelProject value={projectId} onChange={onProject} disabled={editing} />
			<Input type="search" aria-label={t("Search videos")} placeholder={t("Video title or ID")} value={query} onChange={event => setQuery(event.target.value)} />
			{error ? <p role="alert" className={styles.note}>{error}</p> : null}
			{shown.length ? (
				<>
					<div className={styles.selectionHeader}>
						<label className={styles.checkRow}>
							<Checkbox checked={all} indeterminate={!all && shown.some(selected)} onCheckedChange={checked => toggle(shown, checked)} />
							{search ? t("All found") : t("All videos")} · {shown.length}
						</label>
						<span className={app.muted} role="status">
							{editing ? t("To add: {length}, to remove: {length2}", {length: add.length, length2: remove.length}) : t("In the project: {length}", {length: items.filter(selected).length})}
						</span>
					</div>
					<ul className={`${app.rows} ${styles.selection}`}>
						{shown.map(item => (
							<li key={item.id}>
								<label className={app.rowItem}>
									<Checkbox checked={selected(item)} onCheckedChange={checked => toggle([item], checked)} />
									<span className={`${app.rowName} ${styles.uploadTitle}`}>
										{item.title}
										<span className={app.muted}>
											{item.publishedAt ? formatDateTime(item.publishedAt) : t("Scheduled for {dateTime}", {dateTime: formatDateTime(item.scheduledAt!)})}
										</span>
									</span>
								</label>
							</li>
						))}
					</ul>
				</>
			) : !error ? (
				<p className={app.muted}>{!uploads ? t("Loading videos…") : search ? t("Nothing found.") : t("No videos available. Update the channel and try again.")}</p>
			) : null}
			<DialogFooter>
				<Button variant="outline" onClick={onClose}>{t("Cancel")}</Button>
				{remove.length ? (
					<Confirm
						trigger={<Button disabled={busy}>{t("Save selection")}</Button>}
						title={t("Remove {n} video from the project “{name}”?|Remove {n} videos from the project “{name}”?", {n: remove.length, name: project?.name})}
						description={t("The discussions will be deleted. The videos will stay on YouTube and will not come back when the channel syncs. You can add them again by hand.")}
						action={t("Save changes")}
						onConfirm={() => void save()}
					/>
				) : (
					<Button disabled={busy || !add.length} onClick={() => void save()}>{t("Save selection")}</Button>
				)}
			</DialogFooter>
		</div>
	);
}

export function UploadChoice({
	channelId,
	onSelect,
	action = t("Link video"),
}: {
	channelId: string;
	onSelect: (youtubeId: string, title: string) => void;
	action?: string;
}) {
	const {slug} = useWorkspace();
	const [uploads, setUploads] = useState<YoutubeUpload[] | null>(null);
	const [selected, setSelected] = useState("");
	const [failed, setFailed] = useState(false);
	const load = useCallback(async () => {
		try {
			setUploads((await api.youtubeUploads(slug, channelId)).uploads);
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, [slug, channelId]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load);
	return (
		<div className={app.form}>
			{failed ? (
				<p role="alert">{t("Could not load the videos.")}</p>
			) : uploads?.length ? (
				<NativeSelect aria-label={t("Video on the channel")} value={selected} onChange={event => setSelected(event.target.value)}>
					<NativeSelectOption value="">{t("Choose a video on the channel")}</NativeSelectOption>
					{uploads.map(upload => (
						<NativeSelectOption key={upload.id} value={upload.id}>
							{formatDateTime(upload.publishedAt)} · {upload.title}
						</NativeSelectOption>
					))}
				</NativeSelect>
			) : (
				<p className={app.muted}>{uploads ? t("No videos available. Update the channel after publishing.") : t("Loading videos…")}</p>
			)}
			<div className={app.rowActions}>
				<Button
					size="sm"
					variant="outline"
					onClick={() =>
						void api
							.youtubeSync(slug, channelId)
							.then(() => toast.add({title: t("Updating the channel")}))
							.catch(cause => toast.add({type: "error", title: errorText(cause, t("Could not update the channel."))}))
					}
				>
					{t("Update channel")}
				</Button>
				<Button
					size="sm"
					disabled={!uploads?.some(item => item.id === selected)}
					onClick={() => onSelect(selected, uploads?.find(item => item.id === selected)?.title ?? "")}
				>
					{action}
				</Button>
			</div>
		</div>
	);
}
