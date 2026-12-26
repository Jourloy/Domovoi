"use client";

import {ChartColumnIcon, CalendarIcon, ChevronLeftIcon, ChevronRightIcon, ListIcon, PlusIcon, SlidersHorizontalIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type DragEvent, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {picked, sheet} from "@/components/cast/figures";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {api, errorText, type Video, type VideoFormat, type VideoWorkflow} from "@/lib/api";
import {count, formatDateTime} from "@/lib/format";
import {inside, perLanguage, rich, t} from "@/lib/language";
import {weekdayNames} from "@/lib/recurrences";
import {
	awaitingYoutube,
	calendarDates,
	dayOf,
	fromLocalInput,
	isLate,
	isOut,
	monthDays,
	moveToDay,
	releaseAt,
	scheduledOnYoutube,
	stageNames,
	stageOrder,
	videoFormats,
	waitsFor,
} from "@/lib/videos";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {UserAvatar, WaitingIcon} from "./icons";
import {PageHeader} from "./page-header";
import {VideoAnalytics} from "./video-analytics";
import {VideoWorkflowDialog} from "./video-workflow";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import issues from "./issues.module.css";
import styles from "./videos.module.css";

type View = "list" | "calendar" | "analytics";
const VIEW_KEY = "domovoi:view:videos";

export function VideosPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const [view, setView] = useState<View>("list");
	const [format, setFormat] = useState<VideoFormat | "">("");
	const [state, setState] = useState<{videos: Video[]; workflow: VideoWorkflow | null} | null>(null);
	const [failed, setFailed] = useState(false);
	const [editing, setEditing] = useState(false);
	const [creating, setCreating] = useState(false);

	useEffect(() => {
		try {
			const saved = localStorage.getItem(VIEW_KEY);
			if (saved === "calendar" || saved === "analytics") setView(saved);
		} catch {
			// Private mode: the list stays.
		}
	}, []);
	const choose = (next: View) => {
		setView(next);
		try {
			localStorage.setItem(VIEW_KEY, next);
		} catch {
			// Not remembered, still switched.
		}
	};

	const load = useCallback(async () => {
		try {
			const [videos, {workflows}] = await Promise.all([api.videos(ws.slug, projectId), api.videoWorkflows(ws.slug)]);
			setState({videos, workflow: workflows.find(item => item.projectId === projectId) ?? null});
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, [ws.slug, projectId]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load);
	useEffect(() => {
		const onFocus = () => void load();
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [load]);

	const move = async (video: Video, day: string) => {
		const publishAt = moveToDay(video.publishAt, day);
		if (publishAt === video.publishAt) return;
		const put = (value: string | null) =>
			setState(
				current =>
					current && {
						...current,
						videos: current.videos.map(item => (item.id === video.id ? {...item, publishAt: value} : item)),
					}
			);
		put(publishAt);
		try {
			await api.updateVideo(ws.slug, video.identifier, {publishAt});
			announceIssuesChanged();
		} catch (cause) {
			put(video.publishAt);
			toast.add({title: errorText(cause, t("Could not move the video.")), type: "error"});
		}
	};

	const {videos: all, workflow} = state ?? {videos: [], workflow: null};
	const visible = view === "analytics" ? all : all.filter(video => !video.imported || !isOut(video));
	const videos = format ? visible.filter(video => video.format === format) : visible;
	const setup = ws.isHuman ? (
		<Button variant={workflow ? "outline" : "default"} onClick={() => setEditing(true)}>
			<SlidersHorizontalIcon aria-hidden="true" strokeWidth={1.5} />
			{t("Set up stages")}
		</Button>
	) : null;

	return (
		<>
			<PageHeader
				title={t("Videos")}
				description={t("From idea to publication. Agents write briefs and edit, you review and accept.")}
				actions={
					<>
						{ws.isOwner ? (
							<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/settings?tab=channels&project=${projectId}`} />}>
								{t("YouTube channels")}
							</Button>
						) : null}
						{workflow ? setup : null}
						{workflow ? (
							<Button onClick={() => setCreating(true)}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								{t("New video")}
							</Button>
						) : null}
					</>
				}
			/>
			{state === null ? (
				failed ? (
					<Empty>
						<EmptyHeader>
							<EmptyTitle>{t("Could not load the videos")}</EmptyTitle>
							<EmptyDescription>{t("The service did not respond. The videos have not changed.")}</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button onClick={() => void load()}>{t("Try again")}</Button>
						</EmptyContent>
					</Empty>
				) : (
					<div className={issues.skeleton} aria-busy="true" aria-label={t("Loading videos")}>
						{[0, 1, 2, 3].map(row => (
							<Skeleton key={row} className={issues.skeletonRow} />
						))}
					</div>
				)
			) : !workflow ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{t("Video stages are not set up yet")}</EmptyTitle>
						<EmptyDescription>
							{t("Choose the stages of work on a video and who is responsible for them.{part}", {part: ws.isOwner ? t(" To sync with YouTube, connect a channel.") : null})}
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>{setup}</EmptyContent>
				</Empty>
			) : (
				<section className={issues.view} aria-label={t("Videos")}>
					<div className={issues.toolbar}>
						<div className={issues.toolbar} role="group" aria-label={t("View")}>
							<Button
								variant={view === "list" ? "default" : "outline"}
								aria-pressed={view === "list"}
								onClick={() => choose("list")}
							>
								<ListIcon aria-hidden="true" strokeWidth={1.5} />
								{t("List")}
							</Button>
							<Button
								variant={view === "calendar" ? "default" : "outline"}
								aria-pressed={view === "calendar"}
								onClick={() => choose("calendar")}
							>
								<CalendarIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Calendar")}
							</Button>
							<Button
								variant={view === "analytics" ? "default" : "outline"}
								aria-pressed={view === "analytics"}
								onClick={() => choose("analytics")}
							>
								<ChartColumnIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Analytics")}
							</Button>
						</div>
						<NativeSelect aria-label={t("Video format")} value={format} onChange={event => setFormat(event.target.value as VideoFormat | "")}>
							<NativeSelectOption value="">{t("All formats · {length}", {length: visible.length})}</NativeSelectOption>
							{Object.entries(videoFormats).map(([key, name]) => (
								<NativeSelectOption key={key} value={key}>
									{name} · {visible.filter(video => video.format === key).length}
								</NativeSelectOption>
							))}
						</NativeSelect>
					</div>
					{view !== "analytics" && visible.length < all.length ? (
						<p className={app.muted}>
							{rich("YouTube archive · {n} video. <button>Open analytics</button>|YouTube archive · {n} videos. <button>Open analytics</button>", {n: all.length - visible.length, button: text => <Button size="sm" variant="link" onClick={() => choose("analytics")}>{text}</Button>})}
						</p>
					) : null}
					{view === "analytics" ? (
						<VideoAnalytics projectId={projectId} identifiers={format ? new Set(videos.map(video => video.identifier)) : undefined} />
					) : view === "calendar" ? (
						<PublicationCalendar videos={videos} onMove={move} />
					) : !videos.length && format ? (
						<p className={app.muted} role="status">{t("The project has no videos in this format yet.")}</p>
					) : videos.length === 0 ? (
						<Empty>
							<EmptyHeader>
								<EmptyTitle>{all.length ? t("No videos in progress") : t("No videos yet")}</EmptyTitle>
								<EmptyDescription>{t("Write down an idea, and it will go through every stage up to publication.")}</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button onClick={() => setCreating(true)}>{t("Create video")}</Button>
							</EmptyContent>
						</Empty>
					) : (
						<VideoList videos={videos} />
					)}
				</section>
			)}
			{editing ? (
				<VideoWorkflowDialog
					projectId={projectId}
					workflow={workflow}
					onClose={() => setEditing(false)}
					onSaved={saved => {
						setState(current => current && {...current, workflow: saved});
						setEditing(false);
					}}
				/>
			) : null}
			{creating ? (
				<NewVideoDialog projectId={projectId} initialFormat={format || undefined} onClose={() => setCreating(false)} />
			) : null}
		</>
	);
}

function VideoList({videos}: {videos: Video[]}) {
	const ws = useWorkspace();
	const mine = videos.filter(video => waitsFor(video, ws.viewer.id));
	const planned = videos.filter(video => awaitingYoutube(video) && !video.questionId);
	const unscheduled = videos.filter(video => video.imported && !scheduledOnYoutube(video));
	const grouped = new Set([...mine, ...planned, ...unscheduled]);
	const groups = [
		{key: "waiting", name: t("Waiting for you"), videos: mine},
		{key: "scheduled", name: t("Scheduled on YouTube"), videos: planned},
		{key: "unscheduled", name: t("On YouTube, no release date"), videos: unscheduled},
		...stageOrder.map(stage => {
			const items = videos.filter(video => video.stage === stage && !grouped.has(video));
			if (stage === "published") {
				items.sort((a, b) => Date.parse(releaseAt(b) ?? b.stageAt) - Date.parse(releaseAt(a) ?? a.stageAt));
			}
			return {key: stage, name: stageNames[stage], videos: items};
		}),
	].filter(group => group.videos.length > 0);
	return (
		<>
			<p className={issues.summary} role="status">
				{count(videos.length, ["video", "videos"])}
			</p>
			<div className={issues.list}>
				{groups.map(group => (
					<section
						key={group.key}
						{...sheet}
						className={issues.group}
						aria-labelledby={`videos-${group.key}`}
					>
						<div {...picked(group.key === "waiting")} className={`${issues.groupHeader} ${styles.groupHeader}`}>
							{group.key === "waiting" ? <WaitingIcon /> : null}
							<h2 id={`videos-${group.key}`} className={`${styles.groupName} ${issues.groupName}`}>
								{group.name}
							</h2>
							<span className={issues.groupCount}>{group.videos.length}</span>
						</div>
						<ul className={issues.rows}>
							{group.videos.map(video => {
								const date = group.key === "scheduled" ? video.publishAt : releaseAt(video);
								return (
									<li key={video.id} className={styles.row}>
										<span className={issues.identifier}>{video.identifier}</span>
										<Link href={`/w/${ws.slug}/video/${video.identifier}`} className={issues.title}>
											{video.title}
										</Link>
										<span className={styles.rowMeta}>
											{group.key === "waiting" ? <span className={styles.rowStage}>{stageNames[video.stage]}</span> : null}
											<span className={issues.project}>{videoFormats[video.format]}</span>
											{date ? (
												<time dateTime={date} className={isLate(video) ? issues.dueLate : issues.due}>
													{formatDateTime(date)}
													{isLate(video) ? t(" · overdue") : ""}
												</time>
											) : (
												<span className={issues.due}>{t("No date")}</span>
											)}
											<UserAvatar user={video.stage === "idea" ? video.creator : video.assignee} size="sm" />
										</span>
									</li>
								);
							})}
						</ul>
					</section>
				))}
			</div>
		</>
	);
}

const monthName = perLanguage(locale => new Intl.DateTimeFormat(locale, {month: "long", year: "numeric"}));
const dayName = perLanguage(locale => new Intl.DateTimeFormat(locale, {weekday: "short", day: "numeric", month: "long"}));
const time = perLanguage(locale => new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hourCycle: "h23"}));
/** Its own type: a dragged link carries its address as plain text. */
const DRAG_TYPE = "application/x-domovoi-video";

/** A month of publications: a video is dragged to another day and keeps its time. Its page changes both. */
function PublicationCalendar({videos, onMove}: {videos: Video[]; onMove: (video: Video, day: string) => Promise<void>}) {
	const [month, setMonth] = useState(() => {
		const now = new Date();
		return new Date(now.getFullYear(), now.getMonth(), 1);
	});
	const [over, setOver] = useState<string | null>(null);
	const days = monthDays(month.getFullYear(), month.getMonth());
	const today = dayOf(new Date());
	const turn = (months: number) => setMonth(current => new Date(current.getFullYear(), current.getMonth() + months, 1));

	const byDay = new Map<string, {video: Video; date: string}[]>();
	for (const video of videos) {
		for (const date of calendarDates(video)) {
			const day = dayOf(new Date(date));
			byDay.set(day, [...(byDay.get(day) ?? []), {video, date}]);
		}
	}
	const undated = videos.filter(video => !video.imported && !releaseAt(video) && video.stage !== "published");

	const drop = (event: DragEvent, day: string) => {
		event.preventDefault();
		setOver(null);
		const video = videos.find(item => item.id === event.dataTransfer.getData(DRAG_TYPE));
		if (video) void onMove(video, day);
	};

	return (
		<div className={styles.calendar}>
			<div className={styles.calendarBar}>
				<Button variant="outline" size="icon" aria-label={t("Previous month")} onClick={() => turn(-1)}>
					<ChevronLeftIcon aria-hidden="true" strokeWidth={1.5} />
				</Button>
				<Button variant="outline" size="icon" aria-label={t("Next month")} onClick={() => turn(1)}>
					<ChevronRightIcon aria-hidden="true" strokeWidth={1.5} />
				</Button>
				<h2 className={styles.month} aria-live="polite">
					{monthName().format(month)}
				</h2>
				<Button
					variant="ghost"
					onClick={() => {
						const now = new Date();
						setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
					}}
				>
					{t("Today")}
				</Button>
			</div>
			<div className={styles.weekDays} aria-hidden="true">
				{weekdayNames.map(({short: day}) => (
					<span key={day}>{day}</span>
				))}
			</div>
			<ol className={styles.days}>
				{days.map(date => {
					const day = dayOf(date);
					const list = byDay.get(day) ?? [];
					const outside = date.getMonth() !== month.getMonth();
					return (
						<li
							key={day}
							className={[
								styles.day,
								outside ? styles.dayOutside : "",
								list.length ? "" : styles.dayEmpty,
								over === day ? styles.dayOver : "",
							].join(" ")}
							aria-current={day === today ? "date" : undefined}
							onDragOver={event => {
								if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
								event.preventDefault();
								setOver(day);
							}}
							onDragLeave={() => setOver(current => (current === day ? null : current))}
							onDrop={event => drop(event, day)}
						>
							<time dateTime={day} className={styles.dayNumber}>
								<span className={styles.dayShort}>{date.getDate()}</span>
								<span className={styles.dayLong}>{dayName().format(date)}</span>
							</time>
							{list.map(({video, date}) => (
								<CalendarVideo key={video.id + date} video={video} date={date} />
							))}
						</li>
					);
				})}
			</ol>
			{byDay.size === 0 ? <p className={app.muted}>{t("No video has a release date yet.")}</p> : null}
			{undated.length ? (
				<section className={styles.undated} aria-labelledby="undated-title">
					<h2 id="undated-title" className={issues.groupName}>
						{t("No date")}
					</h2>
					<p className={app.muted}>{t("Drag a video to a day in the calendar, or set the date on its page.")}</p>
					<div className={styles.undatedList}>
						{undated.map(video => (
							<CalendarVideo key={video.id} video={video} />
						))}
					</div>
				</section>
			) : null}
		</div>
	);
}

function CalendarVideo({video, date}: {video: Video; date?: string}) {
	const ws = useWorkspace();
	const late = isLate(video);
	const scheduled = date && video.posts.some(post => post.scheduledAt === date);
	const movable = !video.imported && !isOut(video) && !scheduledOnYoutube(video);
	return (
		<Link
			href={`/w/${ws.slug}/video/${video.identifier}`}
			className={`${styles.event} ${video.stage === "published" ? styles.eventOut : ""} ${late ? styles.eventLate : ""}`}
			draggable={movable}
			onDragStart={event => {
				event.dataTransfer.setData(DRAG_TYPE, video.id);
				event.dataTransfer.effectAllowed = "move";
			}}
		>
			<span className={styles.eventTitle}>{video.title}</span>
			<span className={styles.eventMeta}>
				{date ? `${time().format(new Date(date))} · ` : ""}
				{videoFormats[video.format]}
			</span>
			<span className={styles.eventStage}>
				{scheduled ? t("Scheduled on YouTube") : late ? t("Overdue · {stage}", {stage: inside(stageNames[video.stage])}) : stageNames[video.stage]}
			</span>
		</Link>
	);
}

function NewVideoDialog({
	projectId,
	initialFormat,
	onClose,
}: {
	projectId: string;
	initialFormat?: VideoFormat;
	onClose: () => void;
}) {
	const ws = useWorkspace();
	const router = useRouter();
	const id = useId();
	const [title, setTitle] = useState("");
	const [format, setFormat] = useState(initialFormat);
	const [idea, setIdea] = useState("");
	const [publishAt, setPublishAt] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	/** Straight to the brief when the idea is complete; otherwise it stays with its author. */
	const create = async (start: boolean) => {
		if (!title.trim()) {
			setError(t("Enter the video title."));
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const {video} = await api.createVideo(ws.slug, {
				projectId,
				title: title.trim(),
				format,
				idea,
				publishAt: fromLocalInput(publishAt),
			});
			if (start) {
				await api.submitVideo(ws.slug, video.identifier).catch(() => {
					toast.add({title: t("The video is created but was not sent for a brief. Send it from the video page."), type: "error"});
				});
			}
			announceIssuesChanged();
			router.push(`/w/${ws.slug}/video/${video.identifier}`);
		} catch (cause) {
			setError(errorText(cause, t("Could not create the video. Try again.")));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<form
					className={app.createForm}
					noValidate
					onSubmit={(event: FormEvent) => {
						event.preventDefault();
						void create(true);
					}}
				>
					<DialogHeader>
						<DialogTitle>{t("New video")}</DialogTitle>
						<DialogDescription>{t("A brief is written from the idea. Send it for a brief now, or work on the idea first.")}</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={`${id}-title`}>{t("Title")}</FieldLabel>
						<Input id={`${id}-title`} value={title} maxLength={255} autoFocus onChange={event => setTitle(event.target.value)} />
					</Field>
					<Field>
						<FieldLabel htmlFor={`${id}-format`}>{t("Format")}</FieldLabel>
						<NativeSelect id={`${id}-format`} value={format ?? "video"} onChange={event => setFormat(event.target.value as VideoFormat)}>
							{Object.entries(videoFormats).map(([key, name]) => (
								<NativeSelectOption key={key} value={key}>{name}</NativeSelectOption>
							))}
						</NativeSelect>
					</Field>
					<Field>
						<FieldLabel htmlFor={`${id}-idea`}>{t("Idea")}</FieldLabel>
						<Textarea
							id={`${id}-idea`}
							value={idea}
							rows={6}
							placeholder={t("What to show and why. Markdown works.")}
							onChange={event => setIdea(event.target.value)}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor={`${id}-date`}>{t("Release date, if known")}</FieldLabel>
						<Input
							id={`${id}-date`}
							type="datetime-local"
							value={publishAt}
							onChange={event => setPublishAt(event.target.value)}
						/>
					</Field>
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" disabled={busy} onClick={() => void create(false)}>
							{t("Save idea")}
						</Button>
						<Button type="submit" disabled={busy} aria-busy={busy || undefined}>
							{t("Send for brief")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
