"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {CheckIcon, ChevronDownIcon, EllipsisIcon, PencilIcon, Trash2Icon, Undo2Icon} from "lucide-react";
import {useCallback, useEffect, useEffectEvent, useId, useRef, useState, type ReactNode} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/ui/empty";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Popover, PopoverContent, PopoverTrigger} from "@jourloy/00/ui/popover";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@jourloy/00/ui/tabs";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {
	ApiError,
	api,
	errorText,
	type Activity,
	type AssetOrder,
	type Build,
	type Comment,
	type Model,
	type ModelPart,
	type ModelStage,
	type ModelVersion,
	type ModelWorkflow,
	type ReferenceWorkflow,
} from "@/lib/api";
import {formatDateTime} from "@/lib/format";
import {issueNames, issuePage} from "@/lib/issues";
import {assetList, modelConversation, modelPage, modelPicture, modelReviewVersion, modelStageNames, modelStartTab, modelSteps, modelUndo, modelWaitsFor} from "@/lib/models";
import {ArchiveNotice} from "./archive";
import {AssetFields} from "./asset-fields";
import {BuildAgentsDialog} from "./build-agents";
import {Confirm} from "./confirm";
import {announceIssuesChanged, deleteIssue, useIssuesChanged} from "./create-issue";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {UserAvatar} from "./icons";
import {IssueMark} from "./issue-kind";
import {ProjectMark} from "./label";
import {Discussion, Question, TextEditor, TitleEditor} from "./issue-view";
import {Markdown} from "./markdown";
import {Versions} from "./model-version";
import {ModelWorkflowDialog} from "./model-workflow";
import {ReferenceAgentDialog} from "./reference-agent";
import {ReferenceTurn} from "./reference-turn";
import {SetVariant} from "./set-variant";
import {StageBar, StageNotes} from "./stage";
import {usePageProject, useWorkspace} from "./workspace";
import draft from "./draft-files.module.css";
import issueStyles from "./issue.module.css";
import page from "./model.module.css";
import styles from "./videos.module.css";

type Loaded = {
	model: Model;
	comments: Comment[];
	activity: Activity[];
	workflow?: ModelWorkflow;
	/** Only for a reference, in place of the stages of the models. */
	artist?: ReferenceWorkflow;
};
/** Sends a change of the model and shows the result; `false` when the API has refused it. */
type Run = (change: () => Promise<{model: Model}>, fallback: string) => Promise<boolean>;

/** One view for both sections: `page` is the address it is open at. */
export function ModelView({identifier, page: section = "model"}: {identifier: string; page?: "model" | "reference"}) {
	const ws = useWorkspace();
	const router = useRouter();
	const [state, setState] = useState<Loaded | "loading" | "missing" | "failed">("loading");
	// Uploading and submitting a reference cause two reloads. The earlier one can finish last.
	const latest = useRef(0);
	usePageProject(typeof state === "object" ? state.model.project.id : undefined);

	const load = useCallback(async () => {
		const request = ++latest.current;
		try {
			const [{model}, {comments}, {activity}, {workflows: models}, {workflows: artists}] = await Promise.all([
				api.model(ws.slug, identifier),
				api.comments(ws.slug, identifier),
				api.activity(ws.slug, identifier),
				api.modelWorkflows(ws.slug),
				api.referenceWorkflows(ws.slug),
			]);
			if (request !== latest.current) return;
			// A reference that has become a model moves to the other section, and old links know only one address.
			if (modelPage(model) !== section) return router.replace(`/w/${ws.slug}/${modelPage(model)}/${identifier}${window.location.hash}`);
			const ofProject = (item: {projectId: string}) => item.projectId === model.project.id;
			setState({model, comments, activity, workflow: models.find(ofProject), artist: artists.find(ofProject)});
		} catch (cause) {
			const missing = cause instanceof ApiError && cause.status === 404;
			// References that have become an ordinary issue keep their number, only the page is another.
			const issue = missing ? await api.issue(ws.slug, identifier).catch(() => null) : null;
			if (request !== latest.current) return;
			if (issue && issuePage(issue.issue) === "issue") return router.replace(`/w/${ws.slug}/issue/${identifier}`);
			setState(current => (missing ? "missing" : typeof current === "object" ? current : "failed"));
		}
	}, [ws.slug, identifier, section, router]);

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
			const {model} = await change();
			setState(current => (typeof current === "object" ? {...current, model} : current));
			announceIssuesChanged();
			return true;
		} catch (cause) {
			toast.add({title: errorText(cause, fallback), type: "error"});
			return false;
		}
	}, []);

	if (state === "loading") {
		return (
			<div className={issueStyles.skeleton} aria-busy="true" aria-label={section === "reference" ? "Loading the reference" : "Loading the model"}>
				<Skeleton className={issueStyles.skeletonTitle} />
				<Skeleton className={issueStyles.skeletonBody} />
			</div>
		);
	}
	if (state === "missing" || state === "failed") {
		const reference = section === "reference";
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{state === "missing"
						? reference ? "Reference not found" : "Model not found"
						: reference ? "Could not load the reference" : "Could not load the model"}</EmptyTitle>
					<EmptyDescription>
						{state === "missing"
							? "It was deleted, or the number has a typo."
							: `The service did not respond. ${reference ? "The reference is unchanged" : "The model is unchanged"}.`}
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					{state === "failed" ? <Button onClick={() => void load()}>Try again</Button> : null}
					<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/projects`} />}>
						To projects
					</Button>
				</EmptyContent>
			</Empty>
		);
	}

	return <ModelPage state={state} run={run} load={load} />;
}

const versionTitles: Record<ModelVersion["stage"], string> = {
	finding: "Source model",
	motion_references: "Key poses",
	animating: "Animation",
	references: "References",
	modeling: "Model",
};

function ModelPage({state, run, load}: {state: Loaded; run: Run; load: () => Promise<void>}) {
	const ws = useWorkspace();
	const router = useRouter();
	const {model, comments, activity, workflow, artist} = state;
	const [tab, setTab] = useState<string | null>(null);
	const [selected, setSelected] = useState<Partial<Record<ModelVersion["stage"], string>>>({});
	const [history, setHistory] = useState(false);
	const question = comments.find(comment => comment.id === model.questionId);
	const conversation = modelConversation(comments, model.questionId, activity);
	const stages: ModelVersion["stage"][] = model.isAnimation ? ["animating", "motion_references", "finding", "references"] : ["modeling", "references"];
	const groups = stages.map(stage => model.versions.filter(version => version.stage === stage)).filter(group => group.length);
	const reviewVersion = modelReviewVersion(model);
	const first = modelStartTab(model);
	const active = !tab || (tab === "parts" && !model.parts.length) || (tab === "assets" && !model.assets.length) ? first : tab;
	const kind = model.isAnimation ? "animation" : model.isSet ? "set" : model.isReference ? "reference" : model.setIdentifier ? "asset" : "model";
	const saved = model.assets.filter(asset => asset.stage === "saved").length;

	// The question banner and links from the desktop app both point to #comment-… .
	const openComment = useEffectEvent(() => {
		const hash = window.location.hash;
		if (!hash.startsWith("#comment-")) return;
		setTab("discussion");
		if (!conversation.some(comment => hash === `#comment-${comment.id}`)) setHistory(true);
		requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({block: "center"}));
	});
	useEffect(() => {
		const onHashChange = () => openComment();
		onHashChange();
		window.addEventListener("hashchange", onHashChange);
		return () => window.removeEventListener("hashchange", onHashChange);
	}, []);

	const changeTab = (next: string) => {
		if (window.location.hash.startsWith("#comment-")) {
			window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
		}
		setTab(next === first ? null : next);
	};
	const versionPanel = (versions: ModelVersion[]) => {
		const stage = versions[0].stage;
		return (
			<TabsContent key={stage} value={stage} keepMounted>
				<Versions
					sharedStyle={model.isSet || Boolean(model.setIdentifier)}
					active={stage === active}
					versions={versions}
					shown={versions.find(item => item.id === selected[stage]) ?? versions[0]}
					onSelect={id => setSelected({...selected, [stage]: id === versions[0].id ? undefined : id})}
				/>
			</TabsContent>
		);
	};
	const patch = (change: {title?: string; description?: string}) =>
		run(() => api.updateModel(ws.slug, model.identifier, change), "Could not save the changes.");
	const section = `/w/${ws.slug}/${model.isReference ? "references" : "models"}?project=${model.project.id}`;
	const removeLabel = model.isSet ? "Delete set" : model.isReference ? "Delete reference" : model.isAnimation ? "Delete animation" : model.setIdentifier ? "Delete asset" : "Delete model";
	const remove = async () => {
		try {
			await deleteIssue(ws.slug, model.identifier);
			toast.add({title: `${issueNames[kind]} ${model.identifier} deleted`});
			router.replace(model.setIdentifier ? `/w/${ws.slug}/model/${model.setIdentifier}` : section);
		} catch (cause) {
			toast.add({title: errorText(cause, "Could not delete the issue."), type: "error"});
		}
	};

	return (
		<article className={page.page} aria-labelledby="issue-title">
			<div className={page.header}>
				<nav className={page.crumbs} aria-label="Breadcrumbs">
					<Link href={section}>{model.isReference ? "References" : "3D models"}</Link>
					<span aria-hidden="true">/</span>
					<Link href={`/w/${ws.slug}/projects/${model.project.id}`}>
						<ProjectMark id={model.project.id} /> <span>{model.project.name}</span>
					</Link>
					<span aria-hidden="true">/</span>
					{model.setIdentifier ? (
						<>
							<Link href={`/w/${ws.slug}/model/${model.setIdentifier}`}>Set {model.setIdentifier}</Link>
							<span aria-hidden="true">/</span>
						</>
					) : null}
					<IssueMark kind={kind} />
					<span>{issueNames[kind]} · {model.identifier}</span>
				</nav>
				<Popover>
					<PopoverTrigger render={<Button variant="ghost" size="icon-sm" />} aria-label="Issue details">
						<EllipsisIcon aria-hidden="true" strokeWidth={1.5} />
					</PopoverTrigger>
					<PopoverContent align="end" aria-label="Issue details" className={page.details}>
						<dl className={styles.props}>
							<dt>Stage</dt>
							<dd>{model.isReference && model.stage === "saved" ? "Ready" : modelStageNames[model.stage]}</dd>
							{model.stage !== "saved" && model.stage !== "assets" ? (
								<>
									<dt>Responsible</dt>
									<dd className={styles.person}>
										<UserAvatar user={model.assignee} size="sm" />
										{model.assignee ? model.assignee.name || "Member" : "No agent chosen"}
									</dd>
								</>
							) : null}
							{model.variantOf ? (
								<>
									<dt>{model.isSet ? "Original set" : "Original model"}</dt>
									<dd><Link href={`/w/${ws.slug}/model/${model.variantOf}`}>{model.variantOf}</Link></dd>
								</>
							) : null}
							<dt>Creator</dt>
							<dd>{model.creator.name || "Member"}</dd>
							<dt>Created</dt>
							<dd><time dateTime={model.createdAt}>{formatDateTime(model.createdAt)}</time></dd>
							<dt>Updated</dt>
							<dd><time dateTime={model.updatedAt}>{formatDateTime(model.updatedAt)}</time></dd>
						</dl>
						{model.assets.length ? (
							<p className={issueStyles.muted}>You can delete the set once it has no models left.</p>
						) : (
							<Confirm
								trigger={
									<Button variant="ghost" size="sm" className={issueStyles.danger}>
										<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
										{removeLabel}
									</Button>
								}
								title={`Delete ${model.identifier}?`}
								description={model.setIdentifier
									? "The description, the model versions with their files, and the discussion will be gone for good. The shared reference and the files in the project will stay."
									: model.isReference ? "The description, images, and discussion will be gone for good."
									: "The description, references, all versions with their files, and the discussion will be gone for good. What is already saved in the project will stay."}
								action={removeLabel}
								onConfirm={() => void remove()}
							/>
						)}
					</PopoverContent>
				</Popover>
			</div>
			<TitleEditor label={model.isSet ? "Set title" : model.isReference ? "Reference title" : model.isAnimation ? "Animation title" : "Model title"} title={model.title} onSave={title => patch({title})} />
			{model.deletesAt ? (
				<ArchiveNotice what={issueNames[kind]} kind="issues" id={model.id} name={model.title} deletesAt={model.deletesAt} />
			) : null}
			{question ? <Question question={question} identifier={model.identifier} /> : null}
			<div className={page.layout}>
				<Step
					model={model}
					workflow={workflow}
					artist={artist}
					run={run}
					load={load}
					version={reviewVersion}
					onShowLatest={reviewVersion && (active !== reviewVersion.stage || selected[reviewVersion.stage]) ? () => {
						setSelected({...selected, [reviewVersion.stage]: undefined});
						changeTab(reviewVersion.stage);
					} : undefined}
					onShowHistory={() => {
						setHistory(true);
						changeTab("discussion");
					}}
				/>
				<Tabs value={active} onValueChange={value => changeTab(String(value))} className={page.tabs}>
					<TabsList variant="line" aria-label={model.isAnimation ? "Animation materials" : model.isSet ? "Set materials" : model.isReference ? "Reference materials" : "Model materials"} className={page.tabList}>
						{model.assets.length ? <TabsTrigger value="assets">Assets <span>{saved}/{model.assets.length}</span></TabsTrigger> : null}
						{groups.map(([{stage}]) => (
							<TabsTrigger key={stage} value={stage}>{versionTitles[stage]}</TabsTrigger>
						))}
						<TabsTrigger value="discussion">Discussion</TabsTrigger>
						{model.parts.length ? (
							<TabsTrigger value="parts">
								Sub-issues <span>{model.parts.filter(part => part.doneAt).length}/{model.parts.length}</span>
							</TabsTrigger>
						) : null}
						<TabsTrigger value="description">Description</TabsTrigger>
					</TabsList>
					{groups.map(versionPanel)}
					{model.assets.length ? (
						<TabsContent value="assets" keepMounted>
							<div className={page.assets}>
								{model.assets.map(asset => (
									<AssetCard key={asset.identifier} asset={asset} />
								))}
							</div>
						</TabsContent>
					) : null}
					{model.parts.length ? (
						<TabsContent value="parts">
							<Parts parts={model.parts} />
						</TabsContent>
					) : null}
					<TabsContent value="description" keepMounted>
						<TextEditor
							identifier={model.identifier}
							text={model.description}
							words={{
								label: model.isSet ? "Idea of the set" : model.isReference ? "Reference description" : model.isAnimation ? "Model and motion" : "Model description",
								empty: "No description yet.",
								add: model.isSet ? "Describe the set" : model.isReference ? "Describe the reference" : model.isAnimation ? "Describe the animation" : "Describe the model",
								edit: "Edit description",
								save: "Save description",
								placeholder: model.isSet ? "What the items have in common, where they will stand, and how they should look."
									: model.isReference ? "What to draw, in what style, and what for. Markdown is supported." : model.isAnimation
									? "Which model to find in the project, how it should move, and how long the motion lasts"
									: "What it is, its style and size, and what should move. Markdown is supported.",
							}}
							onSave={description => patch({description})}
						/>
					</TabsContent>
					<TabsContent value="discussion" keepMounted>
						{comments.length > conversation.length || activity.length ? (
							<label className={page.history}>
								<Checkbox checked={history} onCheckedChange={setHistory} />
								Show all agent messages and the change history
							</label>
						) : null}
						<Discussion
							issue={model}
							comments={history ? comments : conversation}
							activity={history ? activity : []}
							onChanged={load}
							created={model.isSet ? "set created" : model.isReference ? "reference created" : model.isAnimation ? "animation created" : "model created"}
							newestFirst
						/>
					</TabsContent>
				</Tabs>
			</div>
		</article>
	);
}

/** An asset of a set as it looks now, accepted right here. Its number and stage are there only until it is ready. */
function AssetCard({asset}: {asset: Model["assets"][number]}) {
	const ws = useWorkspace();
	const {identifier, title, stage, questionId} = asset;
	const [picture, setPicture] = useState<ReturnType<typeof modelPicture> | "loading">("loading");
	/** The version in the picture, while it waits for a decision. */
	const [reviewId, setReviewId] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [refusals, setRefusals] = useState(0);
	// An agent adds a version before it hands the asset on, so a new picture comes with a new stage.
	useEffect(() => {
		let stale = false;
		Promise.all([api.model(ws.slug, identifier), api.attachments(ws.slug, identifier)])
			.then(([{model}, {attachments}]) => ({
				picture: modelPicture(model.versions, attachments),
				reviewId: model.stage === "model_review" ? modelReviewVersion(model)?.id : undefined,
			}))
			// The asset opens from its card without the picture too.
			.catch(() => undefined)
			.then(found => {
				if (stale) return;
				setPicture(found?.picture);
				setReviewId(found?.reviewId);
			});
		return () => {
			stale = true;
		};
	}, [ws.slug, identifier, stage, refusals]);

	const accept = async (versionId: string) => {
		setBusy(true);
		try {
			await api.acceptModel(ws.slug, identifier, versionId);
			setReviewId(undefined);
		} catch (cause) {
			toast.add({title: errorText(cause, "Could not accept the model."), type: "error"});
			// The agent may have shown a newer version meanwhile.
			setRefusals(current => current + 1);
		}
		setBusy(false);
		announceIssuesChanged();
	};

	return (
		<div className={page.asset}>
			<Link className={page.assetLink} href={`/w/${ws.slug}/model/${identifier}`}>
				<span className={page.assetPicture}>
					{picture === "loading" ? (
						<Skeleton />
					) : !picture ? (
						<IssueMark kind="asset" />
					) : picture.video ? (
						<video src={picture.url} muted playsInline preload="metadata" aria-hidden="true" />
					) : (
						// eslint-disable-next-line @next/next/no-img-element -- signed storage URL
						<img src={picture.url} alt="" />
					)}
				</span>
				<strong>{title}</strong>
				{stage !== "saved" || questionId ? (
					<span className={page.assetState}>
						{identifier} · {questionId ? "Needs an answer" : modelStageNames[stage]}
					</span>
				) : null}
			</Link>
			{stage === "model_review" && reviewId && !questionId ? (
				<Button size="sm" disabled={busy} aria-label={`Accept the model “${title}”`} onClick={() => void accept(reviewId)}>
					<CheckIcon aria-hidden="true" strokeWidth={1.5} />
					Accept
				</Button>
			) : null}
		</div>
	);
}

/** What the work was split into: who makes each part, what was asked and what came out. */
function Parts({parts}: {parts: ModelPart[]}) {
	const id = useId();
	return (
		<section className={issueStyles.section} aria-labelledby={id}>
			<h2 id={id} className={issueStyles.h2}>
				Sub-issues
			</h2>
			<p className={issueStyles.muted}>
				{parts.filter(part => part.doneAt).length} of {parts.length} done
			</p>
			<ol className={styles.stageList}>
				{parts.map(part => (
					<li key={part.number} className={styles.stageRow}>
						<div className={styles.stageHead}>
							<UserAvatar user={part.assignee} size="sm" />
							<span className={styles.stageName}>{part.title}</span>
							<span className={part.doneAt ? styles.out : issueStyles.muted}>{part.doneAt ? "Done" : "In progress"}</span>
						</div>
						<Collapsible>
							<CollapsibleTrigger className={styles.stageMore}>
								<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
								<span>
									{[part.assignee?.name ?? "Agent disconnected", part.model, part.result ? "task and result" : "task"]
										.filter(Boolean)
										.join(" · ")}
								</span>
							</CollapsibleTrigger>
							<CollapsibleContent>
								<div className={styles.partBody}>
									<Markdown text={part.task} />
									{part.result ? <Markdown text={part.result} /> : null}
								</div>
							</CollapsibleContent>
						</Collapsible>
					</li>
				))}
			</ol>
		</section>
	);
}

/** What the current stage waits for and the buttons that end it. */
function Step({
	model,
	workflow,
	artist,
	run,
	load,
	version,
	onShowLatest,
	onShowHistory,
}: {
	model: Model;
	workflow?: ModelWorkflow;
	artist?: ReferenceWorkflow;
	run: Run;
	load: () => Promise<void>;
	version?: ModelVersion;
	onShowLatest?: () => void;
	onShowHistory: () => void;
}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	const act = async (change: () => Promise<{model: Model}>, fallback: string) => {
		setBusy(true);
		const done = await run(change, fallback);
		setBusy(false);
		return done;
	};
	const {stage, assignee} = model;
	/** The setup where the agent is replaced: the project's own for its models, or that of the build that ordered this one. */
	const [replacing, setReplacing] = useState<"workflow" | Build | null>(null);
	const replace = async () => {
		if (!model.buildIdentifier) return setReplacing("workflow");
		try {
			setReplacing((await api.build(ws.slug, model.buildIdentifier)).build);
		} catch (cause) {
			toast.add({title: errorText(cause, "Could not load the agents of the project."), type: "error"});
		}
	};
	const onReplaced = () => {
		setReplacing(null);
		announceIssuesChanged();
	};
	/** The project has an agent that checks models before a person. */
	const checked = Boolean(workflow?.stages.find(item => item.stage === "model_check")?.assignee);
	const {steps, current} = modelSteps(stage, checked, model);
	const waiting = modelWaitsFor({...model, questionId: null}, ws.viewer.id);
	const agent = assignee?.name ?? "The agent";
	const accept = (id: string, order?: AssetOrder) =>
		void act(() => api.acceptModel(ws.slug, model.identifier, id, order), "Could not accept the version.");
	/** What is being saved can still be sent back, only there is nothing left to accept. */
	const accepted = stage === "saving" || stage === "saving_animation"
		? model.versions.find(item => item.stage === (stage === "saving" ? "modeling" : "animating"))
		: undefined;
	const shown = version ?? accepted;
	const review = shown ? (
		<Review
			key={shown.id}
			version={shown.number}
			identifier={model.identifier}
			acceptLabel={stage === "source_review" ? "This is the model" : model.variantOf && stage === "references_review" ? "Accept and start the models" : undefined}
			placeholder={{
				finding: "How to recognize the right model and where to look for it",
				motion_references: "Which poses or phases of the motion to change",
				animating: "What to fix in the motion, speed, or transitions",
				references: "What to change in the images, sizes, or materials",
				modeling: "What to fix in the shape, textures, or animations",
			}[shown.stage]}
			busy={busy}
			set={model.isSet && !model.variantOf ? model : undefined}
			onAccept={version ? order => accept(version.id, order) : undefined}
			onReturn={comment =>
				act(
					() => api.returnModel(ws.slug, model.identifier, comment),
					"Could not send the changes. Your text is kept, try again."
				)
			}
		/>
	) : null;

	const content: Record<ModelStage, {title: string; text: string; body?: ReactNode}> = {
		idea: {
			title: "Hand the description over",
			text: model.isSet ? "An agent will draw a shared reference and describe the style of the set." : model.isReference ? "An agent will draw references and send them to you for review." : model.isAnimation
				? "An agent will find the model in the project and show you a snapshot and the file path."
				: "An agent will draw references and specify the size and materials of the model.",
			body: (
				<Button
					disabled={busy || !model.description.trim()}
					onClick={() => void act(() => api.submitModel(ws.slug, model.identifier), "Could not hand the description over.")}
				>
					{model.isAnimation ? "Find the model" : "Request references"}
				</Button>
			),
		},
		finding: {
			title: `${agent} is looking for the model`,
			text: "Check the snapshot and the file path when the agent sends them.",
		},
		source_review: {
			title: "Is this the right model?",
			text: "Confirm the choice so that the agent can draw the key poses. If it is a different model, say in the changes how to find the right one.",
			body: review,
		},
		motion_references: {
			title: `${agent} is drawing the key poses`,
			text: "You will be able to check the motion frame by frame before work on the animation starts.",
		},
		motion_review: {
			title: "Review the motion references",
			text: "Once you confirm, the agent will animate the chosen model by these poses.",
			body: review,
		},
		animating: {
			title: `${agent} is creating the animation`,
			text: "The agent will send a video of the motion and the source file for review.",
		},
		animation_review: {
			title: "Review the animation",
			text: "Watch the video. Once you confirm, the agent will save the animation in the project.",
			body: review,
		},
		saving_animation: {
			title: `${agent} is saving the animation`,
			text: "The file paths and the clip name will appear in the discussion. If the animation needs fixing, send it back and the agent will stop saving.",
			body: review,
		},
		references: {
			title: model.isSet ? `${agent} is drawing the shared reference` : `${agent} is drawing references`,
			text: model.isSet && model.variantOf ? "When the image is ready, you will review the new look of the models in the set."
				: model.isSet ? "When the image is ready, you will choose how many assets the set has and which ones."
				: model.automatic ? "The assignee will check the images and build the model on its own." : model.isReference ? "The finished images and their description will come to you for review." : "The finished references and the model sheet will come to you for review.",
		},
		references_review: {
			title: model.isSet && !model.variantOf ? "Choose what goes into the set" : "Review the references",
			text: model.isSet && model.variantOf ? `Once you accept, agents will start all models of set ${model.variantOf} in this look.`
				: model.isSet ? "A separate agent will build each model from this reference."
				: model.isReference ? "You can keep an accepted reference as it is or turn it into an issue, a 3D model, an asset set, or an animation." : "Once you accept, the agent will start building the model from these images.",
			body: review,
		},
		asset_plan: {
			title: `${agent} is planning the set`,
			text: `Assets in total: ${model.assetCount}. The agent will write a task for each model in the shared style.`,
			body: model.requestedAssets.length ? <ol>{model.requestedAssets.map((item, i) => <li key={i}>{item}</li>)}</ol> : null,
		},
		assets: {
			title: "Assets in progress",
			text: "You can accept a finished model right on its card. To take a closer look or request changes, open it. The set is ready when every model is saved in the project.",
		},
		planning: {
			title: `${agent} is splitting the work into sub-issues`,
			text: "Each sub-issue will get its own agent. If there is nothing to split, the whole model goes straight into work.",
		},
		parts: {
			title: "Agents are working on the sub-issues",
			text: "When all of them are done, an agent will put the model together. A comment restarts the ones that have stopped.",
		},
		modeling: {
			title: `${agent} is building the model`,
			text: model.automatic ? "The agent will save the finished model in the project right away." : "When the model is ready, the agent will show a 360° turnaround, basic animations, and shots from different sides.",
		},
		model_check: {
			title: `${agent} is evaluating the model`,
			text: "Seven agents will check the model independently. Their scores and notes will appear in the discussion. After two returns, you decide whether to accept the model.",
			body: version ? (
				<Button variant="outline" disabled={busy} onClick={() => accept(version.id)}>
					Skip to manual review
				</Button>
			) : null,
		},
		model_review: {
			title: "Review the model",
			text: "Once you accept, the agent will save the files in the project.",
			body: review,
		},
		saving: {
			title: `${agent} is saving the model in the project`,
			text: "The agent will write in the discussion where the files are. If the model needs fixing, send it back and the agent will stop saving.",
			body: review,
		},
		saved: model.isSet ? {
			title: "The set is saved in the project",
			text: "The file paths are in the discussion of each model. You can also make the same models in a different look.",
			body: model.deletesAt ? null : <SetVariant model={model} />,
		} : model.isReference ? {
			title: "The reference is ready",
			text: "You can keep it as it is or turn it into an issue, a 3D model, an asset set, or an animation.",
			body: model.deletesAt ? null : <ReferenceTurn model={model} onTurned={load} />,
		} : {
			title: model.isAnimation ? "The animation is saved in the project" : "The model is saved in the project",
			text: model.automatic ? "The file path is in the model version." : "In the discussion, the agent gave the file path and explained how to use the files.",
			body: model.automatic ? null : <Button size="sm" variant="outline" onClick={onShowHistory}>Open discussion</Button>,
		},
	};
	const {title, text, body} = content[stage];
	const {undoTo} = model;
	const undo = undoTo ? modelUndo(stage, undoTo, model.isReference) : null;

	return (
		<section
			className={page.step}
			aria-labelledby="step-title"
			data-review={version && stage !== "model_check" && !onShowLatest ? "" : undefined}
		>
			<Collapsible className={page.progressGroup}>
				<CollapsibleTrigger className={page.progress}>
					<span className={page.segments} aria-hidden="true">
						{steps.map((item, index) => (
							<span key={item} className={index < current ? page.done : index === current ? page.now : undefined} />
						))}
					</span>
					{current === steps.length ? "All stages complete" : `Stage ${current + 1} of ${steps.length}`}
					<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				</CollapsibleTrigger>
				<CollapsibleContent className={page.route}>
					<StageBar label={model.isAnimation ? "Animation stages" : model.isReference ? "Reference stages" : "Model stages"} steps={steps.map(item => modelStageNames[item])} current={current} />
					{undo && undoTo ? (
						<Confirm
							trigger={
								<Button variant="ghost" size="sm" disabled={busy}>
									<Undo2Icon aria-hidden="true" strokeWidth={1.5} />
									{undo.button}
								</Button>
							}
							title={`${undo.button}?`}
							description={undo.outcome}
							action={undo.button}
							onConfirm={() =>
								void act(() => api.undoModel(ws.slug, model.identifier, undoTo), "Could not go back. Refresh the page.")
							}
						/>
					) : null}
				</CollapsibleContent>
			</Collapsible>
			<div className={page.summary}>
				<strong id="step-title" className={page.stepTitle}>
					{waiting ? <span className={page.marker} aria-hidden="true" /> : null}
					{title}
				</strong>
				<p className={styles.stepText}>{text}</p>
			</div>
			{version && onShowLatest ? (
				<Button size="sm" variant="outline" onClick={onShowLatest}>
					{versionTitles[version.stage]} · Version {version.number}
				</Button>
			) : null}
			{body ? <div hidden={Boolean(onShowLatest)}>{body}</div> : null}
			<StageNotes
				instructions={model.instructions}
				files={model.files}
				assignee={stage === "parts" ? null : assignee}
				setupSection={!assignee && stage !== "parts" && stage !== "assets" && stage !== "saved" ? (model.isReference ? "references" : "models") : undefined}
				projectId={model.project.id}
				asks={Boolean(model.questionId)}
				creating={Boolean(model.buildIdentifier)}
				onReplace={assignee?.kind === "app" || stage === "parts" ? () => void replace() : undefined}
			/>
			{replacing === "workflow" && model.isReference ? (
				<ReferenceAgentDialog
					projectId={model.project.id}
					workflow={artist ?? null}
					onClose={() => setReplacing(null)}
					onSaved={onReplaced}
				/>
			) : replacing === "workflow" ? (
				<ModelWorkflowDialog
					projectId={model.project.id}
					workflow={workflow ?? null}
					onClose={() => setReplacing(null)}
					onSaved={onReplaced}
				/>
			) : replacing ? (
				<BuildAgentsDialog build={replacing} onClose={() => setReplacing(null)} />
			) : null}
		</section>
	);
}

function SetOrder({model, busy, onAccept}: {
	model: Model;
	busy: boolean;
	onAccept: (order: AssetOrder) => void;
}) {
	const [assets, setAssets] = useState({assetCount: model.assetCount ?? 4, text: model.requestedAssets.join("\n")});
	const {requestedAssets, error} = assetList(assets.text, assets.assetCount);
	return (
		<div className={styles.verdict}>
			<AssetFields value={assets} disabled={busy} onChange={setAssets} />
			<Button disabled={busy || Boolean(error)} onClick={() => onAccept({assetCount: assets.assetCount, requestedAssets})}>
				Accept and create the set
			</Button>
		</div>
	);
}

/** One field for what to change, with pictures if words are not enough. Accepting is offered only while it is empty, and
    not at all without `onAccept`: the version has been accepted already. */
export function Review({
	identifier,
	set,
	version,
	acceptLabel,
	placeholder,
	busy,
	onAccept,
	onReturn,
}: {
	identifier: string;
	set?: Model;
	/** Model reviews start with two decisions. The project build keeps its open field. */
	version?: number;
	acceptLabel?: string;
	placeholder: string;
	busy: boolean;
	onAccept?: (order?: AssetOrder) => void;
	onReturn: (comment: string) => Promise<boolean>;
}) {
	const [editing, setEditing] = useState(false);
	const [text, setText] = useState("");
	const [error, setError] = useState<string | null>(null);
	const drafts = useDraftFiles({text, onTextChange: setText, identifier});
	const id = useId();

	const sendBack = async () => {
		setError(drafts.trouble);
		if (!drafts.trouble && (await onReturn(drafts.finalText().trim()))) setText("");
	};

	const corrections = (
		<div ref={drafts.zone} className={styles.verdict} onPaste={drafts.onPaste}>
			<Field>
				<FieldLabel htmlFor={id}>{version === undefined ? "Changes" : `Changes to version ${version}`}</FieldLabel>
				<Textarea
					ref={drafts.field}
					autoFocus={editing}
					id={id}
					className={drafts.dropping ? draft.dropping : undefined}
					value={text}
					rows={4}
					placeholder={placeholder}
					onChange={event => setText(event.target.value)}
				/>
				<DraftFiles drafts={drafts} />
			</Field>
			{error ? <FieldError>{error}</FieldError> : null}
			<div className={issueStyles.formActions}>
				<Button size={version === undefined ? "default" : "sm"} disabled={busy || drafts.uploading || !text.trim()} onClick={() => void sendBack()}>
					{drafts.uploading ? "Uploading files" : "Send changes"}
				</Button>
				{version !== undefined ? (
					<Button size="sm" variant="ghost" disabled={busy || drafts.uploading} onClick={() => {
						setText("");
						setError(null);
						setEditing(false);
					}}>
						Cancel
					</Button>
				) : text.trim() || drafts.uploading || !onAccept ? null : (
					<Button variant="outline" disabled={busy} onClick={() => onAccept()}>
						Accept without changes
					</Button>
				)}
			</div>
		</div>
	);

	if (version === undefined || (editing && !set)) return corrections;
	return (
		<>
			<div hidden={editing}>
				<div className={set ? styles.verdict : page.decisions}>
					{!onAccept ? null : set ? (
						<SetOrder model={set} busy={busy} onAccept={onAccept} />
					) : (
						<Button size="sm" disabled={busy} onClick={() => onAccept()}>
							<CheckIcon aria-hidden="true" strokeWidth={1.5} />
							{acceptLabel ?? `Accept version ${version}`}
						</Button>
					)}
					<Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
						<PencilIcon aria-hidden="true" strokeWidth={1.5} />
						{onAccept ? "Request changes" : "Send back"}
					</Button>
				</div>
			</div>
			{editing ? corrections : null}
		</>
	);
}
