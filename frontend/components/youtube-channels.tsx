"use client";

import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {useCallback, useEffect, useId, useState} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type ChannelList, type YoutubeChannel, type YoutubeSelection, type YoutubeUpload} from "@/lib/api";
import {count, formatDateTime} from "@/lib/format";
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
			<FieldLabel htmlFor={id}>{mode ? "Sync" : "Project"}</FieldLabel>
			<NativeSelect id={id} disabled={disabled} value={value} onChange={event => onChange(event.target.value)}>
				{mode ? <NativeSelectOption value="">Choose videos by hand</NativeSelectOption> : null}
				{ws.projects.map(project => (
					<NativeSelectOption key={project.id} value={project.id}>
						{mode ? `All videos · ${project.name}` : project.name}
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
			toast.add({type: "error", title: errorText(cause, "Could not open Google.")});
			setBusy(false);
		}
	};
	return (
		<section className={app.form}>
			<h2 className={app.h2}>YouTube channels</h2>
			<p className={app.muted}>
				Connect a whole channel to one project, or choose videos for each project by hand.
				Published videos go to analytics, scheduled ones to the calendar. Members see titles,
				links and release dates. Only you see YouTube statistics. Domovoi has read-only access.
			</p>
			{failed ? (
				<Button variant="outline" onClick={() => void reload()}>
					Load the channels again
				</Button>
			) : null}
			{state?.configured ? (
				ws.projects.length ? (
					<div className={app.inline}>
						<ChannelProject mode value={projectId} onChange={setProjectId} />
						<Button disabled={busy} onClick={() => void start()}>
							Connect channel
						</Button>
					</div>
				) : (
					<p className={app.muted}>First, <Link href={`/w/${ws.slug}/projects`}>create a project</Link>.</p>
				)
			) : state ? (
				<p className={app.muted}>The YouTube connection is not set up on this server yet.</p>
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
			toast.add({type: "error", title: errorText(cause, "Could not update the channel.")});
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
				{channel.error || (channel.collectedAt ? "Updated " + formatDateTime(channel.collectedAt) : "Loading videos…")}
			</p>
			{project ? (
				<Link href={`/w/${slug}/videos?project=${project.id}`}>Videos of project “{project.name}”</Link>
			) : (
				<p className={app.muted}>Shared channel. You can add new videos to projects by hand.</p>
			)}
			{channel.mine ? (
				<>
					<form
						className={app.inline}
						onSubmit={event => {
							event.preventDefault();
							void run(
								() => api.youtubeEdit(slug, channel.id, language, projectChanged ? projectId || null : undefined),
								"Channel settings saved"
							);
						}}
					>
						<ChannelProject mode value={projectId} onChange={setProjectId} />
						<Field>
							<FieldLabel htmlFor={channel.id}>Channel language</FieldLabel>
							<Input
								id={channel.id}
								maxLength={40}
								value={language}
								onChange={event => setLanguage(event.target.value)}
								placeholder="For example, English"
							/>
						</Field>
						{projectChanged ? (
							<p className={app.muted}>
								Videos already added will stay in place. {projectId
									? "All free videos from the archive and new uploads will go to the selected project."
									: "After you save, you can remove extra videos and choose others."}
							</p>
						) : null}
						<Button type="submit" disabled={busy || (language.trim() === channel.language && !projectChanged)}>
							Save
						</Button>
					</form>
					{selecting ? <SelectUploads channel={channel} onClose={() => setSelecting(false)} /> : null}
					<div className={app.rowMain} style={{flexWrap: "wrap", flex: "none"}}>
						<Button size="sm" variant="outline" disabled={busy || projectChanged || !projects.length} onClick={() => setSelecting(true)}>
							Choose videos
						</Button>
						<Button
							size="sm"
							variant="outline"
							disabled={busy}
							onClick={() => void run(() => api.youtubeSync(slug, channel.id), "Updating the channel")}
						>
							Update
						</Button>
						<Confirm
							trigger={
								<Button size="sm" variant="ghost" disabled={busy}>
									Disconnect
								</Button>
							}
							title={"Disconnect “" + channel.name + "”?"}
							description="Domovoi will delete the key, the list of videos and the YouTube statistics. Links and publication marks in the videos will stay."
							action="Disconnect"
							onConfirm={() => void run(() => api.youtubeDisconnect(slug, channel.id), "Channel disconnected")}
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
			<DialogContent closeLabel="Close" className={app.createDialog}>
				<DialogHeader>
					<DialogTitle>Videos of the channel “{channel.name}”</DialogTitle>
					<DialogDescription>
						Select the videos you need or clear the ones you do not. Videos in progress and in other projects are hidden.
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
			cause => { if (active) setError(errorText(cause, "Could not load the videos.")); }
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
			toast.add({title: "Video list updated"});
			onClose();
		} catch (cause) {
			setError(errorText(cause, "Could not save the selection."));
			setBusy(false);
		}
	};
	const project = projects.find(item => item.id === projectId);
	const all = shown.every(selected);
	return (
		<div className={app.createForm}>
			<ChannelProject value={projectId} onChange={onProject} disabled={editing} />
			<Input type="search" aria-label="Search videos" placeholder="Video title or ID" value={query} onChange={event => setQuery(event.target.value)} />
			{error ? <p role="alert" className={styles.note}>{error}</p> : null}
			{shown.length ? (
				<>
					<div className={styles.selectionHeader}>
						<label className={styles.checkRow}>
							<Checkbox checked={all} indeterminate={!all && shown.some(selected)} onCheckedChange={checked => toggle(shown, checked)} />
							{search ? "All found" : "All videos"} · {shown.length}
						</label>
						<span className={app.muted} role="status">
							{editing ? `To add: ${add.length}, to remove: ${remove.length}` : `In the project: ${items.filter(selected).length}`}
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
											{item.publishedAt ? formatDateTime(item.publishedAt) : `Scheduled for ${formatDateTime(item.scheduledAt!)}`}
										</span>
									</span>
								</label>
							</li>
						))}
					</ul>
				</>
			) : !error ? (
				<p className={app.muted}>{!uploads ? "Loading videos…" : search ? "Nothing found." : "No videos available. Update the channel and try again."}</p>
			) : null}
			<DialogFooter>
				<Button variant="outline" onClick={onClose}>Cancel</Button>
				{remove.length ? (
					<Confirm
						trigger={<Button disabled={busy}>Save selection</Button>}
						title={`Remove ${count(remove.length, ["video", "videos"])} from the project “${project?.name}”?`}
						description="The discussions will be deleted. The videos will stay on YouTube and will not come back when the channel syncs. You can add them again by hand."
						action="Save changes"
						onConfirm={() => void save()}
					/>
				) : (
					<Button disabled={busy || !add.length} onClick={() => void save()}>Save selection</Button>
				)}
			</DialogFooter>
		</div>
	);
}

export function UploadChoice({
	channelId,
	onSelect,
	action = "Link video",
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
				<p role="alert">Could not load the videos.</p>
			) : uploads?.length ? (
				<NativeSelect aria-label="Video on the channel" value={selected} onChange={event => setSelected(event.target.value)}>
					<NativeSelectOption value="">Choose a video on the channel</NativeSelectOption>
					{uploads.map(upload => (
						<NativeSelectOption key={upload.id} value={upload.id}>
							{formatDateTime(upload.publishedAt)} · {upload.title}
						</NativeSelectOption>
					))}
				</NativeSelect>
			) : (
				<p className={app.muted}>{uploads ? "No videos available. Update the channel after publishing." : "Loading videos…"}</p>
			)}
			<div className={app.rowActions}>
				<Button
					size="sm"
					variant="outline"
					onClick={() =>
						void api
							.youtubeSync(slug, channelId)
							.then(() => toast.add({title: "Updating the channel"}))
							.catch(cause => toast.add({type: "error", title: errorText(cause, "Could not update the channel.")}))
					}
				>
					Update channel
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
