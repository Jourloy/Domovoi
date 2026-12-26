"use client";

import {useCallback, useEffect, useState} from "react";
import {Button} from "@/components/cast/button";
import {FieldError} from "@jourloy/00/ui/field";
import {Link} from "@/components/navigation";
import {api, errorText, type Build, type Comment} from "@/lib/api";
import {buildActivity, buildStageNames, buildSteps} from "@/lib/builds";
import {t} from "@/lib/language";
import {modelStageNames} from "@/lib/models";
import {Attachments, AttachmentView} from "./attachments";
import {BuildAgentsDialog} from "./build-agents";
import {BuildScene} from "./build-scene";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {UserAvatar} from "./icons";
import {Discussion} from "./issue-view";
import {MarketReview} from "./market-review";
import {Review} from "./model-view";
import {ReplaceReferences} from "./own-references";
import {StageBar, StageNotes} from "./stage";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./projects.module.css";

export function ProjectBuild({identifier, projectId}: {identifier: string; projectId: string}) {
	const ws = useWorkspace();
	const [build, setBuild] = useState<Build | null>(null);
	const [comments, setComments] = useState<Comment[]>([]);
	const [error, setError] = useState("");
	const [loadError, setLoadError] = useState("");
	const [busy, setBusy] = useState(false);
	const [replacing, setReplacing] = useState(false);

	const load = useCallback(async () => {
		try {
			const [{build}, {comments}] = await Promise.all([
				api.build(ws.slug, identifier),
				api.comments(ws.slug, identifier),
			]);
			setBuild(current => (current && current.revision > build.revision ? current : build));
			setComments(comments);
			setLoadError("");
		} catch (cause) {
			setLoadError(errorText(cause, t("Could not load the project stages.")));
		}
	}, [ws.slug, identifier]);
	useEffect(() => void load(), [load]);
	useIssuesChanged(load);

	const send = async (decision: Promise<{build: Build}>) => {
		setBusy(true);
		setError("");
		try {
			const {build} = await decision;
			setBuild(build);
			announceIssuesChanged();
			return true;
		} catch (cause) {
			setError(errorText(cause, t("Could not send your decision. Try again.")));
			await load();
			return false;
		} finally {
			setBusy(false);
		}
	};
	const decide = (version: Build, action: "approve" | "revise", note?: string) =>
		send(api.reviewBuild(ws.slug, version, action, note));

	if (!build)
		return loadError ? (
			<div className={app.stack}>
				<FieldError>{loadError}</FieldError>
				<Button variant="outline" onClick={() => void load()}>
					{t("Try again")}
				</Button>
			</div>
		) : null;

	const {steps, current} = buildSteps(build);
	const activity = buildActivity(build);
	const {stage, assignee} = build;
	const scene = activity ? <BuildScene key={activity.stage} activity={activity} assignee={assignee} /> : null;
	const judging = stage === "references_review";
	const discussing = stage === "analysis_review";
	const agent = assignee?.kind === "app" && stage !== "assets" ? assignee : null;
	const models = build.models.filter(model => model.questionId);
	const threadId = comments.find(item => item.id === build.questionId)?.parentId ?? build.questionId;
	const discussion = comments.filter(item => (item.parentId ?? item.id) === threadId);

	return (
		<Attachments identifier={identifier}>
			{build.scope ? (
				<details className={styles.details}>
					<summary>{t("Scope of work")}</summary>
					<p className={styles.scope}>{build.scope}</p>
				</details>
			) : null}
			<section className={`${styles.build} ${styles.building}`} aria-labelledby="build-stage">
				<div className={styles.buildHeading}>
					<h2 id="build-stage" className={app.h2}>
						{buildStageNames[stage]}
					</h2>
					{agent ? (
						<span className={styles.lead}>
							<UserAvatar user={agent} size="sm" />
							{agent.name}
						</span>
					) : null}
					{stage === "worker" ? (
						<span>
							{t("{length} of {length2}", {length: build.results.length + 1, length2: build.taskWorkers.length})}
						</span>
					) : null}
					{ws.isHuman && stage !== "done" ? (
						<Button variant="outline" size="sm" className={styles.replace} onClick={() => setReplacing(true)}>
							{t("Replace agents")}
						</Button>
					) : null}
				</div>
				<StageBar label={t("Project creation")} steps={steps} current={current} />
				{discussing ? (
					<MarketReview
						key={build.revision}
						build={build}
						scene={scene}
						busy={busy}
						error={error || loadError}
						onDecide={ws.isHuman ? (action, note) => void decide(build, action, note) : undefined}
					/>
				) : scene}
				{agent ? (
					<StageNotes
						instructions=""
						files={[]}
						assignee={agent}
						projectId={projectId}
						asks={Boolean(build.questionId)}
						creating
					/>
				) : null}
				{judging ? (
					<>
						<div className={styles.gallery}>
							{build.referenceIds.map((id, i) => (
								<AttachmentView key={id} id={id} caption={t("Reference {i}", {i: i + 1})} />
							))}
						</div>
						{ws.isHuman ? (
							<>
								<Review
									key={build.revision}
									identifier={identifier}
									placeholder={t("What should change in the drawings? If they look right, leave this empty.")}
									busy={busy}
									onAccept={() => void decide(build, "approve")}
									onReturn={note => decide(build, "revise", note)}
								/>
								<div className={styles.own}>
									<p className={app.muted}>{t("Not happy with the drawings? Replace them with your own files.")}</p>
									<ReplaceReferences
										identifier={identifier}
										busy={busy}
										error={error}
										onUse={files => void send(api.replaceReferences(ws.slug, build, files))}
									/>
								</div>
							</>
						) : null}
					</>
				) : null}
				{stage === "review" && build.returns >= 2 && build.questionId && ws.isHuman ? (
					<Button variant="outline" disabled={busy} onClick={() => void decide(build, "approve")}>
						{t("Go on to the demo recording")}
					</Button>
				) : null}
				{!discussing && (error || loadError) ? <FieldError>{error || loadError}</FieldError> : null}
				{models.length ? (
					<details className={styles.details} open>
						<summary>{t("3D models · {length}", {length: models.length})}</summary>
						{models.map(model => (
							<Link
								key={model.identifier}
								className={styles.asset}
								href={`/w/${ws.slug}/model/${model.identifier}`}
							>
								{model.title}
								<span>
									{model.questionId ? t("Needs an answer") : modelStageNames[model.stage]}
								</span>
							</Link>
						))}
					</details>
				) : null}
				{discussion.length ? (
					<details className={styles.details} open={Boolean(build.questionId)}>
						<summary>
							{build.questionId ? t("An agent is waiting for your answer") : comments.some(item => item.evaluation) ? t("Build evaluation and comments") : t("Comments")}
						</summary>
						<Discussion
							issue={build}
							comments={discussion}
							activity={[]}
							onChanged={load}
							folded={!build.questionId}
						/>
					</details>
				) : null}
			</section>
			{replacing ? (
				<BuildAgentsDialog build={build} onClose={() => setReplacing(false)} onSaved={setBuild} />
			) : null}
		</Attachments>
	);
}
