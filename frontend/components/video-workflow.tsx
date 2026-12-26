"use client";

import {ChevronRightIcon} from "lucide-react";
import {useId, useState, type FormEvent} from "react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Link} from "@/components/navigation";
import {t} from "@/lib/language";
import {channelLabel, useYoutubeChannels} from "./youtube-channels";
import {Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {FieldError} from "@jourloy/00/ui/field";
import {Switch} from "@jourloy/00/ui/switch";
import {api, errorText, type Platform, type Project, type StageFile, type VideoWorkflow, type WorkStage} from "@/lib/api";
import {agentStages, checkedWork, enabledStages, platformOrder, stageNames, workStages} from "@/lib/videos";
import {AssigneePicker} from "./pickers";
import {StageSetup, useStageUploads, type StageUpload} from "./stage";
import {stageIcons, VideoRoute} from "./video-route";
import {VideoStats} from "./video-stats";
import {PlatformChoice} from "./video-view";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./videos.module.css";

const hints: Record<WorkStage, string> = {
	get brief() { return t("For example: tone of the videos, length, what not to show"); },
	get brief_review() { return t("For example: what a brief must have and when to send it back"); },
	get production() { return t("For example: frame format, where the source files are, font and music"); },
	get video_check() { return t("Which scenes, titles and sound requirements to check"); },
	get review() { return t("What to look at before accepting"); },
	get localization() { return t("For example: what to use for voice-over, what not to translate, which hashtags"); },
	get publication() { return t("For example: which accounts and which tags"); },
};

export function ProjectVideos({project}: {project: Project}) {
	const ws = useWorkspace();
	return (
		<VideoStats
			project={project}
			frame={stats => (
				<section className={styles.projectVideos} aria-labelledby="project-videos">
					<h2 id="project-videos" className={app.h2}>
						<Link href={`/w/${ws.slug}/videos?project=${project.id}`} className={styles.sectionLink}>
							{t("Videos")}
							<ChevronRightIcon aria-hidden="true" strokeWidth={1.5} />
						</Link>
					</h2>
					{stats}
				</section>
			)}
		/>
	);
}

type StageDraft = {
	stage: WorkStage;
	enabled: boolean;
	assigneeId: string | null;
	instructions: string;
	files: StageFile[];
};

export function VideoWorkflowDialog({
	projectId,
	workflow,
	onClose,
	onSaved,
}: {
	projectId: string;
	workflow: VideoWorkflow | null;
	onClose: () => void;
	onSaved: (workflow: VideoWorkflow) => void;
}) {
	const ws = useWorkspace();
	const {state: youtube} = useYoutubeChannels();
	const [channelIds, setChannelIds] = useState(workflow?.channelIds ?? []);
	const [platforms, setPlatforms] = useState<Platform[]>(workflow?.platforms ?? platformOrder);
	const [stages, setStages] = useState<StageDraft[]>(() =>
		workStages.map(stage => {
			const saved = workflow?.stages.find(item => item.stage === stage);
			const mine = ["brief", "production", "video_check", "localization"].includes(stage) ? null : ws.viewer.id;
			return {
				stage,
				enabled: saved?.enabled ?? stage !== "video_check",
				assigneeId: saved ? (saved.assignee?.id ?? null) : mine,
				instructions: saved?.instructions ?? "",
				files: saved?.files ?? [],
			};
		})
	);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const change = (stage: WorkStage, part: (current: StageDraft) => Partial<StageDraft>) =>
		setStages(current => current.map(item => (item.stage === stage ? {...item, ...part(item)} : item)));
	const enabled = enabledStages(stages);
	const needsEvaluator = enabled.includes("video_check") && !stages.find(item => item.stage === "video_check")?.assigneeId;

	const {uploads, attach} = useStageUploads<WorkStage>(projectId, (stage, file) =>
		change(stage, current => ({files: [...current.files, file]}))
	);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			const input = {platforms, channelIds, stages: stages.map(item => ({...item, files: item.files.map(file => file.id)}))};
			onSaved((await api.saveVideoWorkflow(ws.slug, projectId, input)).workflow);
		} catch (cause) {
			setError(errorText(cause, t("Could not save the stages. Try again.")));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<form className={app.createForm} onSubmit={submit} noValidate>
					<DialogHeader>
						<DialogTitle>{t("Video stages")}</DialogTitle>
					</DialogHeader>
					<VideoRoute
						enabled={enabled}
						who={stage => {
							const assigneeId = stages.find(item => item.stage === stage)?.assigneeId;
							return (assigneeId && ws.member(assigneeId)) || null;
						}}
					/>
					<PlatformChoice value={platforms} onChange={setPlatforms} />
					{platforms.includes("youtube") && youtube?.channels.length ? (
						<fieldset className={styles.platforms}>
							<legend>{t("YouTube channels for new videos")}</legend>
							{youtube.channels.map(channel => (
								<label key={channel.id}>
									<Checkbox
										checked={channelIds.includes(channel.id)}
										onCheckedChange={on =>
											setChannelIds(current =>
												on ? [...current, channel.id] : current.filter(item => item !== channel.id)
											)
										}
									/>
									{channelLabel(channel)}
								</label>
							))}
						</fieldset>
					) : null}
					<ul className={styles.stageList} aria-label={t("Stages")}>
						{stages.map(draft => (
							<StageRow
								key={draft.stage}
								draft={draft}
								on={enabled.includes(draft.stage)}
								// The last stage stays: a video has to go through something.
								locked={enabled.length === 1 && enabled[0] === draft.stage}
								needsReview={draft.stage === "video_check" && !enabled.includes("review")}
								uploads={uploads.filter(item => item.stage === draft.stage)}
								onChange={part => change(draft.stage, () => part)}
								onAttach={files => files.forEach(file => void attach(draft.stage, file))}
							/>
						))}
					</ul>
					{workflow ? (
						<p className={app.muted}>
							{t("This applies to all videos of the project. If you replace an agent that is already working, the new one starts its stage over.")}
						</p>
					) : null}
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							{t("Cancel")}
						</Button>
						<Button type="submit" disabled={busy || uploads.length > 0 || needsEvaluator} aria-busy={busy || undefined}>
							{uploads.length ? t("Uploading files") : t("Save stages")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function StageRow({
	draft,
	on,
	locked,
	needsReview,
	uploads,
	onChange,
	onAttach,
}: {
	draft: StageDraft;
	on: boolean;
	locked: boolean;
	needsReview: boolean;
	uploads: StageUpload[];
	onChange: (part: Partial<StageDraft>) => void;
	onAttach: (files: File[]) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const {stage, assigneeId, instructions, files} = draft;
	const evaluating = on && stage === "brief_review" && assigneeId && ws.member(assigneeId)?.kind === "app";
	const name = stageNames[stage];
	const work = checkedWork[stage];
	// The switch of a check is off and waits while there is nothing to check.
	const waits = !on && draft.enabled && work ? stageNames[work] : null;

	return (
		<li className={styles.stageRow}>
			<div className={styles.stageHead}>
				<Switch
					id={`${id}-on`}
					size="sm"
					checked={on}
					disabled={locked || needsReview || Boolean(waits)}
					onCheckedChange={enabled => onChange({enabled})}
				/>
				<AtmosphereIcon name={stageIcons[stage]} size={16} motion="never" className={on ? undefined : styles.stageOff} />
				<label htmlFor={`${id}-on`} className={styles.stageName}>
					{evaluating ? t("Brief evaluator") : name}
				</label>
				{on ? (
					<AssigneePicker
						members={stage === "video_check"
							? ws.members.filter(member => member.kind === "app")
							: agentStages.includes(stage) ? ws.members : ws.members.filter(member => member.kind === "human")}
						value={assigneeId ? (ws.member(assigneeId) ?? null) : null}
						onChange={next => onChange({assigneeId: next})}
						layout="chip"
						title={t("{name}, assignee", {name})}
						none={stage === "video_check" ? t("Choose an evaluator") : t("Nobody assigned")}
					/>
				) : (
					<span className={app.muted}>{needsReview ? t("Turn on “Filming and editing” and “Review”") : waits ? t("Needs the “{waits}” stage", {waits}) : t("Off")}</span>
				)}
			</div>
			{on && stage === "video_check" ? (
				<p className={app.muted}>
					{t("The evaluator checks the match with the brief, editing, picture, sound and file format. If any score is below 9 out of 10, the video goes back to editing. After three returns the decision is yours.")}
				</p>
			) : null}
			{evaluating ? (
				<p className={app.muted}>
					{t("Separate agents check the concept, opening and development, facts, timing and readiness for filming. The brief moves on if every score is above 8 out of 10.")}
				</p>
			) : null}
			{on ? (
				<StageSetup
					name={name}
					hint={hints[stage]}
					instructions={instructions}
					files={files}
					uploads={uploads}
					onChange={onChange}
					onAttach={onAttach}
				/>
			) : null}
		</li>
	);
}
