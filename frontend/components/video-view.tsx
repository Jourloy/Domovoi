"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {CopyIcon, DownloadIcon, PencilIcon, Trash2Icon, UploadIcon} from "lucide-react";
import {useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/ui/empty";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Progress} from "@jourloy/00/ui/progress";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {
	ApiError,
	api,
	errorText,
	type Activity,
	type Comment,
	type Platform,
	type Video,
	type VideoFormat,
	type VideoPatch,
	type VideoPost,
	type VideoStage,
	type VideoVersion,
	type VideoWorkflow,
	type WorkStage,
	type YoutubeChannel,
} from "@/lib/api";
import {languageCodes, languageKey, languageName, steamLink} from "@/lib/analytics";
import {ago, formatDateTime} from "@/lib/format";
import {
	awaitingYoutube,
	enabledStages,
	fromLocalInput,
	isLate,
	isOut,
	nextStage,
	platformNames,
	platformOrder,
	readyVersion,
	stageNames,
	stageOrder,
	timecode,
	toLocalInput,
	videoFormats,
	waitsFor,
	workStages,
} from "@/lib/videos";
import {Confirm} from "./confirm";
import {announceIssuesChanged, deleteIssue, useIssuesChanged} from "./create-issue";
import {UserAvatar} from "./icons";
import {IssueMark} from "./issue-kind";
import {ProjectMark} from "./label";
import {Discussion, Question, TextEditor, TitleEditor} from "./issue-view";
import {TimecodeContext} from "./markdown";
import {StageBar, StageNotes} from "./stage";
import {VideoAnalytics} from "./video-analytics";
import {UploadChoice, channelLabel, useYoutubeChannels} from "./youtube-channels";
import {usePageProject, useWorkspace} from "./workspace";
import issueStyles from "./issue.module.css";
import styles from "./videos.module.css";
import waiting from "./waiting.module.css";

type Loaded = {video: Video; workflow?: VideoWorkflow; comments: Comment[]; activity: Activity[]};
/** Sends a change of the video and shows the result; `false` when the API has refused it. */
type Run = (change: () => Promise<{video: Video}>, fallback: string) => Promise<boolean>;

export function VideoView({identifier}: {identifier: string}) {
	const ws = useWorkspace();
	const router = useRouter();
	const [state, setState] = useState<Loaded | "loading" | "missing" | "failed">("loading");
	const [analyticsOpen, setAnalyticsOpen] = useState(false);
	usePageProject(typeof state === "object" ? state.video.project.id : undefined);
	/** The version on the screen; null is always the newest one of the video itself. */
	const [shownId, setShownId] = useState<string | null>(null);
	const player = useRef<HTMLVideoElement>(null);
	/** Where to start the version that is being opened. */
	const startAt = useRef(0);

	const load = useCallback(async () => {
		try {
			const [{video}, {comments}, {activity}, {workflows}] = await Promise.all([
				api.video(ws.slug, identifier),
				api.comments(ws.slug, identifier),
				api.activity(ws.slug, identifier),
				api.videoWorkflows(ws.slug),
			]);
			setState({video, comments, activity, workflow: workflows.find(item => item.projectId === video.project.id)});
		} catch (cause) {
			setState(current =>
				cause instanceof ApiError && cause.status === 404 ? "missing" : typeof current === "object" ? current : "failed"
			);
		}
	}, [ws.slug, identifier]);

	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load, identifier);
	useEffect(() => {
		const onFocus = () => void load();
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [load]);

	const run = useCallback<Run>(async (change, fallback) => {
		try {
			const {video} = await change();
			setState(current => (typeof current === "object" ? {...current, video} : current));
			announceIssuesChanged();
			return true;
		} catch (cause) {
			toast.add({title: errorText(cause, fallback), type: "error"});
			return false;
		}
	}, []);

	if (state === "loading") {
		return (
			<div className={issueStyles.skeleton} aria-busy="true" aria-label="Loading the video">
				<Skeleton className={issueStyles.skeletonTitle} />
				<Skeleton className={issueStyles.skeletonBody} />
			</div>
		);
	}
	if (state === "missing" || state === "failed") {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{state === "missing" ? "Video not found" : "Could not load the video"}</EmptyTitle>
					<EmptyDescription>
						{state === "missing" ? "It was deleted, or the number is wrong." : "The server did not respond. The video has not changed."}
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					{state === "failed" ? <Button onClick={() => void load()}>Try again</Button> : null}
					<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/projects`} />}>
						Go to projects
					</Button>
				</EmptyContent>
			</Empty>
		);
	}

	const {video, workflow, comments, activity} = state;
	const newest = video.versions.find(version => !version.language);
	const shown = video.versions.find(version => version.id === shownId) ?? newest;
	const question = comments.find(comment => comment.id === video.questionId);
	const patch = (change: VideoPatch) =>
		run(() => api.updateVideo(ws.slug, video.identifier, change), "Could not change the video.");

	const openTimecode = (number: number, seconds: number) => {
		const version = video.versions.find(item => item.number === number);
		if (!version) {
			toast.add({title: `The video has no version ${number}.`});
			return;
		}
		player.current?.scrollIntoView({block: "center"});
		if (version.id === shown?.id && player.current) player.current.currentTime = seconds;
		else {
			startAt.current = seconds;
			setShownId(version.id);
		}
	};
	const remove = async () => {
		try {
			await deleteIssue(ws.slug, video.identifier);
			toast.add({title: `Video ${video.identifier} deleted`});
			router.replace(`/w/${ws.slug}/videos?project=${video.project.id}`);
		} catch (cause) {
			toast.add({title: errorText(cause, "Could not delete the video."), type: "error"});
		}
	};

	const source = video.imported ? video.posts[0] : null;
	const step = video.imported ? null : (
		<Step video={video} workflow={workflow} shown={shown} player={player} run={run} onUploaded={() => setShownId(null)} />
	);
	// The texts are written once the video is accepted: until then it may change.
	const hasPosts = !video.imported && stageOrder.indexOf(video.stage) >= stageOrder.indexOf("localization");

	return (
		<TimecodeContext.Provider value={openTimecode}>
			<div className={issueStyles.layout}>
				<article className={issueStyles.main} aria-labelledby="issue-title">
					<nav className={issueStyles.crumbs} aria-label="Path to the video">
						<Link href={`/w/${ws.slug}/videos?project=${video.project.id}`}>Videos</Link>
						<span aria-hidden="true">/</span>
						<IssueMark kind="video" />
						<span>{videoFormats[video.format]} · {video.identifier}</span>
						<a href="#properties" className={issueStyles.jump}>Properties</a>
					</nav>
					{question ? <Question question={question} identifier={video.identifier} /> : null}
					<TitleEditor label="Video title" title={video.title} onSave={title => patch({title})} />
					{source ? (
						<p className={issueStyles.muted}>
							{source.channel ?? "YouTube"} · {source.publishedAt
								? `Published ${formatDateTime(source.publishedAt)}`
								: source.scheduledAt ? `Scheduled for ${formatDateTime(source.scheduledAt)}` : "Release date unknown"}
							{source.url ? <> · <a href={source.url} target="_blank" rel="noopener noreferrer">Open on YouTube</a></> : null}
						</p>
					) : (
						<Stages stage={video.stage} enabled={workflow ? enabledStages(workflow.stages) : workStages} />
					)}
					{shown ? (
						<section className={styles.player} aria-label="Watch the video">
							<Player
								key={shown.id}
								version={shown}
								ref={player}
								startAt={startAt}
								freshUrl={async () =>
									(await api.video(ws.slug, video.identifier)).video.versions.find(item => item.id === shown.id)?.url
								}
							/>
							<div className={styles.versions}>
								{video.versions.length > 1 ? (
									<div className={styles.versionButtons} role="group" aria-label="Version">
										{video.versions.map(version => (
											<Button
												key={version.id}
												variant={version.id === shown.id ? "default" : "outline"}
												aria-pressed={version.id === shown.id}
												onClick={() => setShownId(version === newest ? null : version.id)}
											>
												Version {version.number}
												{version.language ? `, ${languageName(version.language)}` : ""}
											</Button>
										))}
									</div>
								) : null}
								<p className={issueStyles.muted}>
									Version {shown.number}
									{shown.language ? `, ${languageName(shown.language)}` : ""}, {shown.author.name || "member"}, {ago(shown.createdAt)}
									{shown.id === video.acceptedVersionId ? ". Accepted" : ""}
								</p>
								<Download version={shown} />
							</div>
							<LocalFile version={shown} />
						</section>
					) : null}
					{video.stage === "brief_review" ? null : step}
					{hasPosts ? <Posts video={video} patch={patch} run={run} /> : null}
					{source?.publishedAt ? (
						<VideoAnalytics projectId={video.project.id} identifier={video.identifier} />
					) : video.posts.some(post => post.publishedAt) ? (
						<details className={issueStyles.section} onToggle={event => setAnalyticsOpen(event.currentTarget.open)}>
							<summary className={issueStyles.h2}>Video analytics</summary>
							{analyticsOpen ? <VideoAnalytics projectId={video.project.id} identifier={video.identifier} /> : null}
						</details>
					) : null}
					{video.imported || video.stage === "idea" ? null : (
						<section className={issueStyles.section} aria-labelledby="brief-title">
							<h2 id="brief-title" className={issueStyles.h2}>
								Brief
							</h2>
							<TextEditor
								identifier={video.identifier}
								text={video.brief}
								words={{
									label: "Video brief",
									empty: "No brief yet.",
									add: "Write brief",
									edit: "Edit brief",
									save: "Save brief",
									placeholder: "The first two seconds, the shots in order, what must be there and what must not. Markdown is supported.",
								}}
								onSave={brief => patch({brief})}
							/>
						</section>
					)}
					{video.stage === "brief_review" ? step : null}
					{video.imported ? null : (
						<section className={issueStyles.section} aria-labelledby="idea-title">
							<h2 id="idea-title" className={issueStyles.h2}>
								Idea
							</h2>
							<TextEditor
								identifier={video.identifier}
								text={video.idea}
								words={{
									label: "Video idea",
									empty: "The idea is not described yet.",
									add: "Describe idea",
									edit: "Edit idea",
									save: "Save idea",
									placeholder: "What to show and why. Markdown is supported.",
								}}
								onSave={idea => patch({idea})}
							/>
						</section>
					)}
					<Discussion issue={video} comments={comments} activity={activity} onChanged={load} created="video created" />
				</article>

				<aside id="properties" className={issueStyles.side} aria-label="Video properties">
					<dl className={styles.props}>
						<dt>Format</dt>
						<dd>
							<NativeSelect aria-label="Video format" value={video.format} onChange={event => void patch({format: event.target.value as VideoFormat})}>
								{Object.entries(videoFormats).map(([key, name]) => (
									<NativeSelectOption key={key} value={key}>{name}</NativeSelectOption>
								))}
							</NativeSelect>
						</dd>
						<dt>{video.imported ? "Source" : "Stage"}</dt>
						<dd>{video.imported ? "YouTube" : awaitingYoutube(video) ? "Scheduled on YouTube" : stageNames[video.stage]}</dd>
						{video.imported || video.stage === "idea" || video.stage === "published" || awaitingYoutube(video) ? null : (
							<>
								<dt>Responsible</dt>
								<dd className={styles.person}>
									<UserAvatar user={video.assignee} size="sm" />
									{video.assignee?.name ?? "No one assigned"}
								</dd>
							</>
						)}
						<dt>Project</dt>
						<dd>
							<ProjectMark id={video.project.id} />{" "}
							<Link href={`/w/${ws.slug}/projects/${video.project.id}`}>{video.project.name}</Link>
						</dd>
					</dl>
					{/* Once it is out, its posts tell when. */}
					{video.imported || video.posts.some(post => post.publishedAt || post.scheduledAt) ? null : (
						<PublishAt key={video.publishAt} video={video} onSave={publishAt => patch({publishAt})} />
					)}
					{video.imported ? null : (
						<PlatformChoice
							value={[...new Set(video.posts.map(post => post.platform))]}
							onChange={platforms => void patch({platforms})}
							locked={video.posts.filter(post => post.publishedAt || post.scheduledAt).map(post => post.platform)}
						/>
					)}
					<p className={issueStyles.facts}>
						Creator: {video.creator.name || "member"}. Created{" "}
						<time dateTime={video.createdAt} title={formatDateTime(video.createdAt)}>
							{ago(video.createdAt)}
						</time>
						, updated{" "}
						<time dateTime={video.updatedAt} title={formatDateTime(video.updatedAt)}>
							{ago(video.updatedAt)}
						</time>
						.
					</p>
					<Confirm
						trigger={
							<Button variant="ghost" size="sm" className={issueStyles.danger}>
								<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
								Delete video
							</Button>
						}
						title={`Delete ${video.identifier}?`}
						description={video.imported
							? "The video will disappear from the project with its discussion. It will stay on YouTube. You can add it again by hand in the channel settings."
							: "Domovoi will delete the versions, texts and discussion. Posts on the platforms will stay. Linked YouTube videos will not come back when the channel syncs."}
						action="Delete video"
						onConfirm={() => void remove()}
					/>
				</aside>
			</div>
		</TimecodeContext.Provider>
	);
}

function Stages({stage, enabled}: {stage: VideoStage; enabled: WorkStage[]}) {
	// The video may stand at a stage that has been switched off since.
	// It is translated only when somebody asks for that, so the stage is not on the way of every video.
	const steps = stageOrder.filter(
		item =>
			item === "idea" || (item !== "published" && (item === stage || (item !== "localization" && enabled.some(on => on === item))))
	);
	return (
		<StageBar
			label="Video stages"
			steps={steps.map(item => stageNames[item])}
			current={stage === "published" ? steps.length : steps.indexOf(stage)}
		/>
	);
}

/**
 * Keeps the link it was opened with: each refresh of the page signs a new one, and the player would start over.
 * An expired link is replaced once the player trips over it.
 */
function Player({
	version,
	ref,
	startAt,
	freshUrl,
}: {
	version: VideoVersion;
	ref: RefObject<HTMLVideoElement | null>;
	startAt: RefObject<number>;
	freshUrl: () => Promise<string | undefined>;
}) {
	const [src, setSrc] = useState(version.url);
	const [failed, setFailed] = useState(false);
	const retried = useRef(false);

	const onError = async () => {
		if (retried.current) {
			setFailed(true);
			return;
		}
		retried.current = true;
		startAt.current = ref.current?.currentTime ?? 0;
		const url = await freshUrl().catch(() => undefined);
		if (url && url !== src) setSrc(url);
		else setFailed(true);
	};

	return (
		<>
			<video
				ref={ref}
				className={styles.video}
				src={src}
				controls
				playsInline
				preload="metadata"
				aria-label={`Video, version ${version.number}`}
				onLoadedMetadata={event => {
					retried.current = false;
					setFailed(false);
					if (startAt.current) event.currentTarget.currentTime = startAt.current;
					startAt.current = 0;
				}}
				onError={() => void onError()}
			/>
			{failed ? (
				<p role="alert" className={styles.note}>
					The browser could not open this file. Download it to watch in another player.
				</p>
			) : null}
		</>
	);
}

function Download({version}: {version: VideoVersion}) {
	const megabytes = new Intl.NumberFormat("en-US", {maximumFractionDigits: 1}).format(version.size / 1_000_000);
	return (
		<Button variant="outline" nativeButton={false} render={<a href={version.downloadUrl} />}>
			<DownloadIcon aria-hidden="true" strokeWidth={1.5} />
			Download, {megabytes} MB
		</Button>
	);
}

/** The name the file has on the computer it came from: agents there find it by that. */
function LocalFile({version}: {version: VideoVersion}) {
	return (
		<p className={styles.localFile}>
			<span className={issueStyles.muted}>File on your computer</span>
			<code>{version.fileName}</code>
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label={`Copy file name ${version.fileName}`}
				onClick={() => void copy(version.fileName, "File name copied")}
			>
				<CopyIcon aria-hidden="true" strokeWidth={1.5} />
			</Button>
		</p>
	);
}

/** The button that hands the video on, by the stage it goes to. */
const handOver: Record<VideoStage, string> = {
	idea: "",
	brief: "Send to brief",
	brief_review: "Send to brief review",
	production: "Send to filming",
	video_check: "Send to analysis",
	review: "Send to review",
	localization: "",
	publication: "Send to publication",
	published: "Finish video",
};
/** Where the brief an agent has written goes. */
// The dialog takes the choice of platforms from this file.
const VideoWorkflowDialog = dynamic(() => import("./video-workflow").then(module => module.VideoWorkflowDialog));

const briefGoes: Partial<Record<VideoStage, string>> = {
	brief_review: "goes to review",
	production: "goes straight to filming",
	publication: "goes straight to publication",
	published: "finishes the work on the video",
};

/** What the current stage waits for and the buttons that end it. */
function Step({
	video,
	workflow,
	shown,
	player,
	run,
	onUploaded,
}: {
	video: Video;
	workflow?: VideoWorkflow;
	shown?: VideoVersion;
	player: RefObject<HTMLVideoElement | null>;
	run: Run;
	onUploaded: () => void;
}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	const [replacing, setReplacing] = useState(false);
	const act = async (change: () => Promise<{video: Video}>, fallback: string) => {
		setBusy(true);
		const done = await run(change, fallback);
		setBusy(false);
		return done;
	};
	const submit = () => void act(() => api.submitVideo(ws.slug, video.identifier), "Could not pass the video on.");
	const accept = (versionId?: string) =>
		void act(() => api.acceptVideo(ws.slug, video.identifier, versionId), "Could not accept the video.");
	const sendBack = (comment: string) =>
		act(() => api.returnVideo(ws.slug, video.identifier, comment), "Could not send the video back. Your text is saved, try again.");

	if (awaitingYoutube(video)) {
		return (
			<section className={styles.step} aria-labelledby="step-title">
				<h2 id="step-title" className={styles.stepTitle}>Release is scheduled on YouTube</h2>
				<p className={styles.stepText}>You can change the date in YouTube Studio. After the release, Domovoi updates the publication automatically.</p>
			</section>
		);
	}
	const {stage, assignee} = video;
	const agent = assignee?.kind === "app" ? assignee.name : null;
	const nobody = !assignee && stage !== "idea" && stage !== "published";
	const newest = video.versions.find(version => !version.language);
	const accepted = readyVersion(video, null);
	const enabled: VideoStage[] = workflow ? enabledStages(workflow.stages) : workStages;
	const next = workflow ? nextStage(stage, workflow) : stageOrder[stageOrder.indexOf(stage) + 1];

	const translates = enabled.includes("localization");
	const translator = workflow?.stages.find(item => item.stage === "localization")?.assignee?.name;
	// Until the owner has chosen the languages, there is nothing to publish with.
	const prepared = !translates || video.language !== null;
	const localize = (
		<Localize
			key={`${video.language} ${video.languages}`}
			video={video}
			translatable={Boolean(accepted)}
			busy={busy}
			onSend={input => act(() => api.localizeVideo(ws.slug, video.identifier, input), "Could not send the video for translation.")}
		/>
	);
	const again = translates ? (
		<details className={styles.again}>
			<summary>Add languages or fix translations and texts</summary>
			{localize}
		</details>
	) : null;

	const content: Record<VideoStage, {title: string; text: ReactNode; body?: ReactNode}> = {
		idea: {
			title: "Start work on the idea",
			text:
				next === "brief"
					? "Describe what to show and why. The brief is written from this idea: shots, texts, length and constraints."
					: "Describe what to show and why: the brief stage is off in this project.",
			body: (
				<Button disabled={busy} onClick={submit}>
					{handOver[next]}
				</Button>
			),
		},
		brief: {
			title: agent ? `${agent} is writing the brief` : "Write the brief",
			text: agent
				? `The finished brief ${briefGoes[next]}.`
				: "The video is made from it: the first two seconds, the shots in order, what must be there and what must not.",
			body: (
				<Button variant={agent ? "outline" : "default"} disabled={busy || !video.brief.trim()} onClick={submit}>
					Brief is ready
				</Button>
			),
		},
		brief_review: {
			title: agent ? `${agent} is evaluating the brief` : "Review the brief",
			text: agent
				? "Five independent evaluations will appear in the discussion. You can accept the brief or send it back with changes at any time."
				: `Accept it, and ${next === "production" ? "filming starts" : "the video moves on"}. If something is wrong, write what to change and send the brief back.`,
			body: (
				<Verdict
					accept="Accept brief"
					back="Send brief back"
					placeholder="What to change in the brief"
					busy={busy}
					onAccept={() => accept()}
					onReturn={sendBack}
				/>
			),
		},
		production: {
			title: agent ? `${agent} is making the video` : "Shoot and edit the video",
			text: agent
				? next === "video_check"
					? "The evaluator will check the finished version before you watch it."
					: next === "review"
						? "The finished version will come to you for review."
						: "Review is off in this project: the finished version moves on right away."
				: "Upload the file and pass the video on.",
			body: (
				<div className={issueStyles.formActions}>
					<Upload video={video} run={run} onUploaded={onUploaded} primary={!agent && !newest} />
					<Button variant={agent || !newest ? "outline" : "default"} disabled={busy || !newest} onClick={submit}>
						{handOver[next]}
					</Button>
				</div>
			),
		},
		video_check: {
			title: agent ? `${agent} is evaluating the video` : "Video analysis",
			text: "Scores and notes will appear in the discussion. If every criterion gets at least 9 out of 10, the video moves on to review. Otherwise it goes back to editing.",
			body: newest && shown ? (
				<Verdict
					accept="Move to review"
					back="Send back to editing"
					placeholder="What to fix in the video"
					busy={busy}
					blocked={shown.id === newest.id ? undefined : "Open the latest version."}
					moment={{version: shown.number, player}}
					onAccept={() => accept(newest.id)}
					onReturn={sendBack}
				/>
			) : null,
		},
		review: {
			title: newest ? `Watch version ${newest.number}` : "Watch the video",
			text: `You can tie notes to a second of the video.${translates ? " Translations and texts for the platforms are made after you accept the video." : ""}`,
			body: (
				<>
					{newest && shown ? (
						<Verdict
							accept={`Accept version ${newest.number}`}
							back="Send back for changes"
							placeholder="What to fix in the video"
							busy={busy}
							blocked={shown.id === newest.id ? undefined : "This is an old version. You can accept only the latest one."}
							moment={{version: shown.number, player}}
							onAccept={() => accept(newest.id)}
							onReturn={sendBack}
						/>
					) : null}
					<Upload video={video} run={run} onUploaded={onUploaded} />
				</>
			),
		},
		localization: {
			title: agent ? `${agent} is preparing translations and texts` : "Translate the video and write the texts",
			text: agent
				? "When everything is ready, the video returns to publication. You can take it back earlier."
				: "Upload the video in each language, fill in the texts for the platforms and send it to publication.",
			body: (
				<>
					{video.languages.length ? (
						<ul className={styles.translations} aria-label="Translations">
							{video.languages.map(language => {
								const version = readyVersion(video, language);
								return (
									<li key={language}>
										<span className={styles.translationName}>{languageName(language)}</span>
										<span className={issueStyles.muted}>{version ? `Ready, version ${version.number}` : "Not uploaded yet"}</span>
										<Upload video={video} run={run} onUploaded={onUploaded} language={language} again={Boolean(version)} />
									</li>
								);
							})}
						</ul>
					) : null}
					<Button variant={agent ? "outline" : "default"} disabled={busy} onClick={submit}>
						{handOver[next]}
					</Button>
				</>
			),
		},
		publication: {
			title: !prepared
				? "Prepare the video for publication"
				: isOut(video)
					? "Publish the video on the other platforms"
					: video.publishAt
						? `Publish the video on ${formatDateTime(video.publishAt)}`
						: "Publish the video",
			text: prepared
				? `${accepted ? "Download the files, copy the texts and post" : "Post"} the video on the platforms. Mark each one once it is out: that closes the video in the calendar.`
				: `Choose the languages to translate it into. ${translator ?? "The person or agent you assign in the video stage settings"} will make the translations and texts for the platforms. Then the video comes back here.`,
			body: (
				<>
					{prepared ? again : localize}
					{video.posts.some(post => post.publishedAt) || !(enabled.includes("production") || enabled.includes("brief")) ? null : (
						<Verdict
							back="Send back for changes"
							placeholder="What to fix in the video itself"
							busy={busy}
							onReturn={sendBack}
						/>
					)}
				</>
			),
		},
		published: video.posts.every(post => post.publishedAt)
			? {title: "The video is out", text: "It is published on every selected platform.", body: accepted ? again : null}
			: {title: "The video is done", text: "It has passed every stage. Publication is off in this project."},
	};
	const {title, text, body} = content[stage];
	const {instructions = "", files = []} = workflow?.stages.find(item => item.stage === stage) ?? {};

	return (
		<section
			className={`${styles.step} ${waitsFor({...video, questionId: null}, ws.viewer.id) ? waiting.waiting : ""}`}
			aria-labelledby="step-title"
		>
			<h2 id="step-title" className={styles.stepTitle}>
				{title}
			</h2>
			<p className={styles.stepText}>{text}</p>
			<StageNotes
				instructions={instructions}
				files={files}
				assignee={assignee}
				setupSection={nobody ? "videos" : undefined}
				projectId={video.project.id}
				asks={Boolean(video.questionId)}
				onReplace={agent && stage !== "idea" && stage !== "published" ? () => setReplacing(true) : undefined}
			/>
			{replacing ? (
				<VideoWorkflowDialog
					projectId={video.project.id}
					workflow={workflow ?? null}
					onClose={() => setReplacing(false)}
					onSaved={() => {
						setReplacing(false);
						announceIssuesChanged();
					}}
				/>
			) : null}
			{body}
		</section>
	);
}

/** What the accepted video is translated into and what to mind: the texts for the platforms come with that. */
function Localize({
	video,
	translatable,
	busy,
	onSend,
}: {
	video: Video;
	/** There is an accepted file; without it only the texts can be written. */
	translatable: boolean;
	busy: boolean;
	onSend: (input: {
		language: string;
		languages: string[];
		posts: Record<string, string>;
		comment: string;
	}) => Promise<boolean>;
}) {
	const id = useId();
	const channels = video.posts.flatMap(post => (post.channelId && post.language ? {id: post.id, language: languageKey(post.language)} : []));
	const [language, setLanguage] = useState(video.language ?? "en");
	const [chosen, setChosen] = useState<string[]>(
		video.language ? video.languages : languageCodes.filter(code => channels.some(channel => channel.language === code))
	);
	const [comment, setComment] = useState("");
	const languages = translatable ? chosen.filter(code => code !== language) : [];
	const dropped = video.languages.filter(code => !languages.includes(code));

	return (
		<form
			className={styles.verdict}
			onSubmit={event => {
				event.preventDefault();
				// A channel in one of the languages gets the translation, not the video itself.
				const posts = channels.filter(channel => languages.includes(channel.language)).map(channel => [channel.id, channel.language]);
				void onSend({language, languages, posts: Object.fromEntries(posts), comment: comment.trim()});
			}}
		>
			<Field>
				<FieldLabel htmlFor={`${id}-language`}>Video language</FieldLabel>
				<NativeSelect id={`${id}-language`} value={language} onChange={event => setLanguage(event.target.value)}>
					{languageCodes.map(code => (
						<NativeSelectOption key={code} value={code}>
							{languageName(code)}
						</NativeSelectOption>
					))}
				</NativeSelect>
			</Field>
			{translatable ? (
				<fieldset className={`${styles.platforms} ${styles.languages}`}>
					<legend>Translate into</legend>
					{languageCodes
						.filter(code => code !== language)
						.map(code => (
							<label key={code} htmlFor={`${id}-${code}`}>
								<Checkbox
									id={`${id}-${code}`}
									checked={chosen.includes(code)}
									onCheckedChange={on => setChosen(current => (on ? [...current, code] : current.filter(item => item !== code)))}
								/>
								{languageName(code)}
							</label>
						))}
				</fieldset>
			) : null}
			{dropped.length ? (
				<p className={styles.stepText}>
					Texts in the removed languages will be deleted, except for posts that are already out: {dropped.map(languageName).join(", ")}.
				</p>
			) : null}
			<Field>
				<FieldLabel htmlFor={`${id}-comment`}>Notes for the translations and texts</FieldLabel>
				<Textarea
					id={`${id}-comment`}
					value={comment}
					rows={3}
					placeholder="For example: do not translate the name of the game, fix the title at 0:07 in German"
					onChange={event => setComment(event.target.value)}
				/>
			</Field>
			<div className={issueStyles.formActions}>
				<Button type="submit" disabled={busy}>
					{languages.length ? "Send for translation and texts" : "Send for texts without translation"}
				</Button>
			</div>
		</form>
	);
}

/** Accept, or write what to change and send back. With a player the remark can name the second on the screen. */
function Verdict({
	accept,
	back,
	placeholder,
	busy,
	blocked,
	moment,
	onAccept,
	onReturn,
}: {
	accept?: string;
	back: string;
	placeholder: string;
	busy: boolean;
	/** Why it cannot be accepted now. */
	blocked?: string;
	moment?: {version: number; player: RefObject<HTMLVideoElement | null>};
	onAccept?: () => void;
	onReturn: (comment: string) => Promise<boolean>;
}) {
	const [text, setText] = useState("");
	const field = useRef<HTMLTextAreaElement>(null);
	const id = useId();

	const addMoment = () => {
		const element = moment?.player.current;
		if (!element) return;
		element.pause();
		const stamp = `v${moment.version} ${timecode(element.currentTime)} — `;
		setText(current => (current.trim() ? `${current.trimEnd()}\n${stamp}` : stamp));
		field.current?.focus();
	};

	return (
		<div className={styles.verdict}>
			{accept ? (
				<div className={issueStyles.formActions}>
					<Button disabled={busy || Boolean(blocked)} onClick={onAccept}>
						{accept}
					</Button>
				</div>
			) : null}
			{blocked ? <p className={styles.stepText}>{blocked}</p> : null}
			<Field>
				<FieldLabel htmlFor={id}>Changes</FieldLabel>
				<Textarea
					ref={field}
					id={id}
					value={text}
					rows={4}
					placeholder={placeholder}
					onChange={event => setText(event.target.value)}
				/>
			</Field>
			<div className={issueStyles.formActions}>
				{moment ? (
					<Button variant="outline" onClick={addMoment}>
						Add a note at this second
					</Button>
				) : null}
				<Button
					variant="outline"
					disabled={busy || !text.trim()}
					onClick={() =>
						void onReturn(text.trim()).then(done => {
							if (done) setText("");
						})
					}
				>
					{back}
				</Button>
			</div>
		</div>
	);
}

function Upload({
	video,
	run,
	onUploaded,
	primary = false,
	language,
	again = video.versionCount > 0,
}: {
	video: Video;
	run: Run;
	onUploaded: () => void;
	primary?: boolean;
	/** Of the translation that is uploaded. */
	language?: string;
	again?: boolean;
}) {
	const ws = useWorkspace();
	const input = useRef<HTMLInputElement>(null);
	const upload = useRef<AbortController | null>(null);
	const [share, setShare] = useState<number | null>(null);
	useEffect(() => () => upload.current?.abort(), []);
	// The upload lives in this page: closing it would lose what has been sent.
	const busy = share !== null;
	useEffect(() => {
		if (!busy) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [busy]);

	const send = async (file: File) => {
		const controller = new AbortController();
		upload.current = controller;
		setShare(0);
		const done = await run(async () => {
			try {
				return await api.uploadVersion(ws.slug, video.identifier, file, setShare, controller.signal, language);
			} catch (cause) {
				if (controller.signal.aborted) throw new ApiError(400, "", "Upload stopped.");
				throw cause;
			}
		}, "The file did not upload. Try again.");
		setShare(null);
		if (done) onUploaded();
	};

	if (share !== null) {
		const percent = Math.round(share * 100);
		return (
			<div className={styles.upload}>
				<Progress value={percent} aria-label="Uploading the video" />
				<span className={issueStyles.muted}>Uploading, {percent}%. Do not close the page.</span>
				<Button variant="outline" onClick={() => upload.current?.abort()}>
					Stop
				</Button>
			</div>
		);
	}
	return (
		<>
			<input
				ref={input}
				type="file"
				accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
				className={issueStyles.srOnly}
				tabIndex={-1}
				aria-hidden="true"
				onChange={event => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (file) void send(file);
				}}
			/>
			<Button
				variant={primary ? "default" : "outline"}
				size={language ? "sm" : undefined}
				aria-label={language ? `Upload translation: ${languageName(language)}` : undefined}
				onClick={() => input.current?.click()}
			>
				<UploadIcon aria-hidden="true" strokeWidth={1.5} />
				{again ? "Upload new version" : language ? "Upload translation" : "Upload video"}
			</Button>
		</>
	);
}

function Posts({video, patch, run}: {video: Video; patch: (change: VideoPatch) => Promise<boolean>; run: Run}) {
	const ws = useWorkspace();
	const {state} = useYoutubeChannels();
	const channels = state?.channels ?? [];
	const available = channels.filter(channel => !video.posts.some(post => post.channelId === channel.id));
	const [steam, setSteam] = useState("");
	useEffect(() => {
		let live = true;
		void api
			.projectStats(ws.slug, video.project.id)
			.then(result => {
				if (live) setSteam(result.sources.find(source => source.platform === "steam")?.url ?? "");
			})
			.catch(() => {});
		return () => {
			live = false;
		};
	}, [ws.slug, video.project.id]);
	// The video itself, then its translations; one that is out stays here even if its language was taken off.
	const translations = [...new Set([null, ...video.languages, ...video.posts.map(post => post.translation)])];
	return (
		<section className={issueStyles.section} aria-labelledby="posts-title">
			<h2 id="posts-title" className={issueStyles.h2}>
				Publications
			</h2>
			{translations.map(translation => {
				const posts = video.posts.filter(post => post.translation === translation);
				const version = readyVersion(video, translation);
				const language = translation ?? video.language;
				if (!posts.length) return null;
				return (
					<section key={translation} className={styles.language} aria-label={language ? languageName(language) : "Original"}>
						<div className={styles.languageHead}>
							<h3 className={styles.languageName}>
								{language ? languageName(language) : "Original"}
								{language && !translation ? ", original" : ""}
							</h3>
							{version ? <Download version={version} /> : null}
						</div>
						{version ? <LocalFile version={version} /> : translation ? <p className={issueStyles.muted}>The translation is not uploaded yet.</p> : null}
						<ul className={styles.posts}>
							{posts.map(post => (
								<Post
									key={post.id}
									post={post}
									video={video}
									patch={patch}
									run={run}
									steam={steam}
									channels={channels.filter(
										channel => post.channelId ? channel.id === post.channelId : channel.mine && !channel.projectId && available.includes(channel)
									)}
								/>
							))}
						</ul>
					</section>
				);
			})}
			{available.length ? (
				<NativeSelect
					aria-label="Add YouTube channel"
					value=""
					onChange={event => {
						const channel = available.find(item => item.id === event.target.value);
						if (!channel) return;
						const language = languageKey(channel.language);
						void patch({addChannelId: channel.id, channelLanguage: video.languages.includes(language) ? language : undefined});
					}}
				>
					<NativeSelectOption value="">Add YouTube channel</NativeSelectOption>
					{available.map(channel => (
						<NativeSelectOption key={channel.id} value={channel.id}>
							{channelLabel(channel)}
						</NativeSelectOption>
					))}
				</NativeSelect>
			) : null}
		</section>
	);
}

async function copy(text: string, done: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.add({title: done});
	} catch {
		toast.add({title: "The browser did not allow copying the text. Select it and copy it by hand.", type: "error"});
	}
}

function Post({
	channels,
	steam,
	post,
	video,
	patch,
	run,
}: {
	channels: YoutubeChannel[];
	steam: string;
	post: VideoPost;
	video: Video;
	patch: (change: VideoPatch) => Promise<boolean>;
	run: Run;
}) {
	const ws = useWorkspace();
	// Under the heading of its language only a channel in another one has to say so.
	const language = post.language && languageKey(post.language);
	const other = language && language !== (post.translation ?? video.language) ? languageName(language) : null;
	const name = [platformNames[post.platform], post.channel, other].filter(Boolean).join(" · ");
	const [selected, setSelected] = useState("");
	const channelId = post.channelId ?? selected;
	const channel = channels.find(item => item.id === channelId);
	const automatic = channel?.projectId === video.project.id;
	const linked = post.youtubeId && channel?.projectId;
	const [editing, setEditing] = useState(false);
	const [title, setTitle] = useState(post.title);
	const [text, setText] = useState(post.text);
	const [url, setUrl] = useState("");
	const id = useId();
	// A video that is done without a publication stage has nothing to mark.
	const publishing = video.stage === "publication" || video.stage === "published";

	const save = async () => {
		if (await patch({posts: [{id: post.id, platform: post.platform, title, text}]})) setEditing(false);
	};

	return (
		<li className={styles.post}>
			<div className={styles.postHead}>
				<h4 className={styles.postName}>{name}</h4>
				{post.scheduledAt ? <span className={styles.out}>Scheduled for {formatDateTime(post.scheduledAt)}</span> : null}
				{post.publishedAt ? <span className={styles.out}>Published {formatDateTime(post.publishedAt)}</span> : null}
				{editing ? null : (
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label={`Edit texts for ${name}${post.translation ? `, ${languageName(post.translation)}` : ""}`}
						onClick={() => {
							setTitle(post.title);
							setText(post.text);
							setEditing(true);
						}}
					>
						<PencilIcon aria-hidden="true" strokeWidth={1.5} />
					</Button>
				)}
			</div>
			{editing ? (
				<form
					className={issueStyles.descriptionForm}
					onSubmit={event => {
						event.preventDefault();
						void save();
					}}
				>
					{post.platform === "youtube" ? (
						<Field>
							<FieldLabel htmlFor={`${id}-title`}>Title</FieldLabel>
							<Input id={`${id}-title`} value={title} maxLength={100} onChange={event => setTitle(event.target.value)} />
						</Field>
					) : null}
					<Field>
						<FieldLabel htmlFor={`${id}-text`}>Description with hashtags</FieldLabel>
						<Textarea id={`${id}-text`} value={text} rows={5} maxLength={5000} onChange={event => setText(event.target.value)} />
					</Field>
					<div className={issueStyles.formActions}>
						<Button type="submit">
							Save texts
						</Button>
						<Button type="button" variant="outline" onClick={() => setEditing(false)}>
							Cancel
						</Button>
					</div>
				</form>
			) : (
				<>
					{post.platform === "youtube" ? (
						<p className={post.title ? styles.postTitle : issueStyles.muted}>{post.title || "No title yet."}</p>
					) : null}
					<p className={post.text ? styles.postText : issueStyles.muted}>{post.text || "No description yet."}</p>
					{post.text || post.title ? (
						<div className={issueStyles.formActions}>
							{post.platform === "youtube" && post.title ? (
								<Button variant="outline" size="sm" onClick={() => void copy(post.title, "Title copied")}>
									<CopyIcon aria-hidden="true" strokeWidth={1.5} />
									Copy title
								</Button>
							) : null}
							{post.text ? (
								<Button variant="outline" size="sm" onClick={() => void copy(post.text, "Description copied")}>
									<CopyIcon aria-hidden="true" strokeWidth={1.5} />
									Copy description
								</Button>
							) : null}
						</div>
					) : null}
				</>
			)}
			<div className={issueStyles.formActions}>
				{steam ? (
					<Button
						size="sm"
						variant="outline"
						onClick={() => void copy(steamLink(steam, post.platform, post.id, false), "Tagged Steam link copied")}
					>
						Copy Steam link
					</Button>
				) : null}
				{post.channelId && !post.publishedAt && !post.scheduledAt ? (
					<Confirm
						trigger={
							<Button size="sm" variant="ghost">
								Remove channel
							</Button>
						}
						title="Remove the channel from the video?"
						description="If several channels are selected, the text for this channel will be deleted too."
						action="Remove"
						onConfirm={() => void patch({removePostId: post.id})}
					/>
				) : null}
			</div>
			{publishing && automatic && !post.youtubeId && !post.publishedAt ? (
				<p className={issueStyles.muted}>
					When it syncs, Domovoi links a video from this channel if only one video at the publication stage has the title “{post.title || video.title}”.
				</p>
			) : publishing && post.platform === "youtube" && !post.youtubeId && channels.some(item => item.mine && !item.projectId) ? (
				<>
					{!post.channelId ? (
						<NativeSelect aria-label="YouTube channel" value={selected} onChange={event => setSelected(event.target.value)}>
							<NativeSelectOption value="">Link a YouTube video</NativeSelectOption>
							{channels.map(channel => (
								<NativeSelectOption key={channel.id} value={channel.id}>
									{channelLabel(channel)}
								</NativeSelectOption>
							))}
						</NativeSelect>
					) : null}
					{channelId ? (
						<UploadChoice
							key={channelId}
							channelId={channelId}
							onSelect={youtubeId =>
								void run(
									() => api.publishPost(ws.slug, video.identifier, post.id, {channelId, youtubeId}),
									"Could not link the video."
								)
							}
						/>
					) : null}
				</>
			) : null}
			{post.scheduledAt && post.url ? (
				<a href={post.url} target="_blank" rel="noopener noreferrer">Open on YouTube</a>
			) : publishing && post.publishedAt ? (
				<div className={styles.publish}>
					{post.url ? (
						<a href={post.url} target="_blank" rel="noopener noreferrer">
							Open post
						</a>
					) : (
						<span className={issueStyles.muted}>No link to the post.</span>
					)}
					{linked ? null : (
						<Button
							variant="ghost"
							size="sm"
							onClick={() => void run(() => api.unpublishPost(ws.slug, video.identifier, post.id), "Could not remove the mark.")}
						>
							Unmark
						</Button>
					)}
				</div>
			) : publishing && !(channel?.mine && !channel.projectId) ? (
				<form
					className={styles.publish}
					onSubmit={event => {
						event.preventDefault();
						void run(
							() => api.publishPost(ws.slug, video.identifier, post.id, {url: url.trim() || null}),
							"Could not mark the video as published."
						);
					}}
				>
					<Field>
						<FieldLabel htmlFor={`${id}-url`}>Link to the post, if any</FieldLabel>
						<Input
							id={`${id}-url`}
							type="url"
							inputMode="url"
							value={url}
							placeholder="https://"
							onChange={event => setUrl(event.target.value)}
						/>
					</Field>
					<Button type="submit">Mark as published</Button>
				</form>
			) : null}
		</li>
	);
}

function PublishAt({video, onSave}: {video: Video; onSave: (publishAt: string | null) => Promise<boolean>}) {
	const saved = toLocalInput(video.publishAt);
	const [value, setValue] = useState(saved);
	const id = useId();
	return (
		<form
			className={styles.sideField}
			onSubmit={event => {
				event.preventDefault();
				void onSave(fromLocalInput(value));
			}}
		>
			<Field>
				<FieldLabel htmlFor={id}>Release date</FieldLabel>
				<Input id={id} type="datetime-local" value={value} onChange={event => setValue(event.target.value)} />
			</Field>
			{isLate(video) ? <FieldError>The date has passed, but the video is not out yet.</FieldError> : null}
			{value === saved ? null : (
				<Button type="submit">
					{value ? "Save date" : "Remove date"}
				</Button>
			)}
		</form>
	);
}

export function PlatformChoice({
	value,
	onChange,
	locked = [],
}: {
	value: Platform[];
	onChange: (platforms: Platform[]) => void;
	/** Platforms the video is out on: their posts stay. */
	locked?: Platform[];
}) {
	const id = useId();
	return (
		<fieldset className={styles.platforms}>
			<legend>Platforms</legend>
			{platformOrder.map(platform => (
				<label key={platform} htmlFor={`${id}-${platform}`}>
					<Checkbox
						id={`${id}-${platform}`}
						checked={value.includes(platform)}
						// The API needs at least one.
						disabled={locked.includes(platform) || (value.length === 1 && value[0] === platform)}
						onCheckedChange={on =>
							onChange(platformOrder.filter(item => (item === platform ? on : value.includes(item))))
						}
					/>
					{platformNames[platform]}
				</label>
			))}
		</fieldset>
	);
}
