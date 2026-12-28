"use client";

import {CheckIcon, ChevronDownIcon, EllipsisIcon, PencilIcon, Trash2Icon, Undo2Icon} from "lucide-react";
import {useCallback, useEffect, useEffectEvent, useId, useRef, useState, type ReactNode} from "react";
import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {Button} from "@jourloy/00/cast/button";
import {sheet} from "@jourloy/00/cast/figures";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Popover, PopoverContent, PopoverTrigger} from "@jourloy/00/ui/popover";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@jourloy/00/cast/tabs";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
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
	type TeamRole,
} from "@/lib/api";
import {formatDateTime} from "@/lib/format";
import {issueNames, issuePage} from "@/lib/issues";
import {rich, t} from "@/lib/language";
import {assetList, modelConversation, modelPage, modelPicture, modelReviewVersion, modelStageNames, modelStartTab, modelSteps, modelUndo, modelWaitsFor} from "@/lib/models";
import {isMaking, roleName, stageRole, teamOf, wayOf} from "@/lib/roles";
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
import {PerformerDialog, StartWork} from "./performer";
import {ReferenceTurn} from "./reference-turn";
import {AskedOf, Requests} from "./requests";
import {SetVariant} from "./set-variant";
import {StageBar, StageNotes, teamLink} from "./stage";
import {useRoles} from "./use-roles";
import {usePageProject, useWorkspace} from "./workspace";
import draft from "./draft-files.module.css";
import issueStyles from "./issue.module.css";
import page from "./model.module.css";
import styles from "./videos.module.css";

type Loaded = {
	model: Model;
	comments: Comment[];
	activity: Activity[];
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
			const [{model}, {comments}, {activity}] = await Promise.all([
				api.model(ws.slug, identifier),
				api.comments(ws.slug, identifier),
				api.activity(ws.slug, identifier),
			]);
			if (request !== latest.current) return;
			// A reference that has become a model moves to the other section, and old links know only one address.
			if (modelPage(model) !== section) return router.replace(`/w/${ws.slug}/${modelPage(model)}/${identifier}${window.location.hash}`);
			setState({model, comments, activity});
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
			<div className={issueStyles.skeleton} aria-busy="true" aria-label={section === "reference" ? t("Loading the reference") : t("Loading the model")}>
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
						? reference ? t("Reference not found") : t("Model not found")
						: reference ? t("Could not load the reference") : t("Could not load the model")}</EmptyTitle>
					<EmptyDescription>
						{state === "missing"
							? t("It was deleted, or the number has a typo.")
							: reference ? t("The service did not respond. The reference is unchanged.") : t("The service did not respond. The model is unchanged.")}
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					{state === "failed" ? <Button onClick={() => void load()}>{t("Try again")}</Button> : null}
					<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/projects`} />}>
						{t("To projects")}
					</Button>
				</EmptyContent>
			</Empty>
		);
	}

	return <ModelPage state={state} run={run} load={load} />;
}

const versionTitles: Record<ModelVersion["stage"], string> = {
	get brief() { return t("Brief"); },
	get finding() { return t("Source model"); },
	get motion_references() { return t("Key poses"); },
	get animating() { return t("Animation"); },
	get references() { return t("References"); },
	get modeling() { return t("Model"); },
};

function ModelPage({state, run, load}: {state: Loaded; run: Run; load: () => Promise<void>}) {
	const ws = useWorkspace();
	const router = useRouter();
	const {model, comments, activity} = state;
	const [roles] = useRoles();
	const team = teamOf(roles?.roles ?? [], model.project.id);
	const [tab, setTab] = useState<string | null>(null);
	const [selected, setSelected] = useState<Partial<Record<ModelVersion["stage"], string>>>({});
	const [history, setHistory] = useState(false);
	const question = comments.find(comment => comment.id === model.questionId);
	const asked = model.requests?.find(request => request.state === "asked");
	const conversation = modelConversation(comments, model.questionId, activity);
	const stages: ModelVersion["stage"][] = model.isAnimation ? ["animating", "motion_references", "finding", "references"] : ["modeling", "references", "brief"];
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
					isSet={model.isSet}
					active={stage === active}
					versions={versions}
					shown={versions.find(item => item.id === selected[stage]) ?? versions[0]}
					onSelect={id => setSelected({...selected, [stage]: id === versions[0].id ? undefined : id})}
				/>
			</TabsContent>
		);
	};
	const patch = (change: {title?: string; description?: string}) =>
		run(() => api.updateModel(ws.slug, model.identifier, change), t("Could not save the changes."));
	const section = `/w/${ws.slug}/${model.isReference ? "references" : "models"}?project=${model.project.id}`;
	const removeLabel = model.isSet ? t("Delete set") : model.isReference ? t("Delete reference") : model.isAnimation ? t("Delete animation") : model.setIdentifier ? t("Delete asset") : t("Delete model");
	const remove = async () => {
		try {
			await deleteIssue(ws.slug, model.identifier);
			toast.add({title: t("{issue} {identifier} deleted", {issue: issueNames[kind], identifier: model.identifier})});
			router.replace(model.setIdentifier ? `/w/${ws.slug}/model/${model.setIdentifier}` : section);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not delete the issue.")), type: "error"});
		}
	};

	return (
		<article className={page.page} aria-labelledby="issue-title">
			<div className={page.header}>
				<nav className={page.crumbs} aria-label={t("Breadcrumbs")}>
					<Link href={section}>{model.isReference ? t("References") : t("3D models")}</Link>
					<span aria-hidden="true">/</span>
					<Link href={`/w/${ws.slug}/projects/${model.project.id}`}>
						<ProjectMark id={model.project.id} /> <span>{model.project.name}</span>
					</Link>
					<span aria-hidden="true">/</span>
					{model.setIdentifier ? (
						<>
							<Link href={`/w/${ws.slug}/model/${model.setIdentifier}`}>{t("Set {setIdentifier}", {setIdentifier: model.setIdentifier})}</Link>
							<span aria-hidden="true">/</span>
						</>
					) : null}
					<IssueMark kind={kind} />
					<span>{issueNames[kind]} · {model.identifier}</span>
				</nav>
				<Popover>
					<PopoverTrigger render={<Button variant="ghost" size="icon-sm" />} aria-label={t("Issue details")}>
						<EllipsisIcon aria-hidden="true" strokeWidth={1.5} />
					</PopoverTrigger>
					<PopoverContent align="end" aria-label={t("Issue details")} className={page.details}>
						<dl className={styles.props}>
							<dt>{t("Stage")}</dt>
							<dd>{model.isReference && model.stage === "saved" ? t("Ready") : modelStageNames[model.stage]}</dd>
							{model.stage !== "saved" && model.stage !== "assets" ? (
								<>
									<dt>{t("Responsible")}</dt>
									<dd className={styles.person}>
										<UserAvatar user={model.assignee} size="sm" />
										{model.assignee ? model.assignee.name || t("Member") : t("No agent chosen")}
										{model.role ? ` · ${roleName(model.role)}` : ""}
									</dd>
								</>
							) : null}
							{model.variantOf ? (
								<>
									<dt>{model.isSet ? t("Original set") : t("Original model")}</dt>
									<dd><Link href={`/w/${ws.slug}/model/${model.variantOf}`}>{model.variantOf}</Link></dd>
								</>
							) : null}
							<dt>{t("Creator")}</dt>
							<dd>{model.creator.name || t("Member")}</dd>
							<dt>{t("Created")}</dt>
							<dd><time dateTime={model.createdAt}>{formatDateTime(model.createdAt)}</time></dd>
							<dt>{t("Updated")}</dt>
							<dd><time dateTime={model.updatedAt}>{formatDateTime(model.updatedAt)}</time></dd>
						</dl>
						{model.assets.length ? (
							<p className={issueStyles.muted}>{t("You can delete the set once it has no models left.")}</p>
						) : (
							<Confirm
								trigger={
									<Button variant="ghost" size="sm" className={issueStyles.danger}>
										<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
										{removeLabel}
									</Button>
								}
								title={t("Delete {identifier}?", {identifier: model.identifier})}
								description={model.setIdentifier
									? t("The description, the model versions with their files, and the discussion will be gone for good. The shared reference and the files in the project will stay.")
									: model.isReference ? t("The description, images, and discussion will be gone for good.")
									: t("The description, references, all versions with their files, and the discussion will be gone for good. What is already saved in the project will stay.")}
								action={removeLabel}
								onConfirm={() => void remove()}
							/>
						)}
					</PopoverContent>
				</Popover>
			</div>
			<TitleEditor label={model.isSet ? t("Set title") : model.isReference ? t("Reference title") : model.isAnimation ? t("Animation title") : t("Model title")} title={model.title} onSave={title => patch({title})} />
			{model.deletesAt ? (
				<ArchiveNotice what={issueNames[kind]} kind="issues" id={model.id} name={model.title} deletesAt={model.deletesAt} />
			) : null}
			{question && asked && !question.retry ? (
				<AskedOf request={asked} question={question} identifier={model.identifier} />
			) : question ? (
				<Question question={question} identifier={model.identifier} />
			) : null}
			{model.requestedFor ? (
				<p className={issueStyles.muted}>
					{rich("Made at the request of an agent for <a>{id}</a>, which waits for it.", {id: model.requestedFor, a: text => <Link href={`/w/${ws.slug}/issue/${model.requestedFor}`}>{text}</Link>})}
				</p>
			) : null}
			{model.requests?.length ? <Requests requests={model.requests} /> : null}
			<div className={page.layout}>
				<Step
					model={model}
					team={team}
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
					<TabsList variant="line" aria-label={model.isAnimation ? t("Animation materials") : model.isSet ? t("Set materials") : model.isReference ? t("Reference materials") : t("Model materials")} className={page.tabList}>
						{model.assets.length ? <TabsTrigger value="assets">{t("Assets")}{" "}<span>{saved}/{model.assets.length}</span></TabsTrigger> : null}
						{groups.map(([{stage}]) => (
							<TabsTrigger key={stage} value={stage}>{versionTitles[stage]}</TabsTrigger>
						))}
						<TabsTrigger value="discussion">{t("Discussion")}</TabsTrigger>
						{model.parts.length ? (
							<TabsTrigger value="parts">
								{t("Sub-issues")}{" "}<span>{model.parts.filter(part => part.doneAt).length}/{model.parts.length}</span>
							</TabsTrigger>
						) : null}
						<TabsTrigger value="description">{t("Description")}</TabsTrigger>
					</TabsList>
					{groups.map(versionPanel)}
					{model.assets.length ? (
						<TabsContent value="assets" keepMounted>
							<div className={page.assets}>
								{model.assets.map(asset => (
									<AssetCard key={asset.identifier} asset={asset} load={load} />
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
								label: model.isSet ? t("Idea of the set") : model.isReference ? t("Reference description") : model.isAnimation ? t("Model and motion") : t("Model description"),
								empty: t("No description yet."),
								add: model.isSet ? t("Describe the set") : model.isReference ? t("Describe the reference") : model.isAnimation ? t("Describe the animation") : t("Describe the model"),
								edit: t("Edit description"),
								save: t("Save description"),
								placeholder: model.isSet ? t("What the items have in common, where they will stand, and how they should look.")
									: model.isReference ? t("What to draw, in what style, and what for. Markdown is supported.") : model.isAnimation
									? t("Which model to find in the project, how it should move, and how long the motion lasts")
									: t("What it is, its style and size, and what should move. Markdown is supported."),
							}}
							onSave={description => patch({description})}
						/>
					</TabsContent>
					<TabsContent value="discussion" keepMounted>
						{comments.length > conversation.length || activity.length ? (
							<label className={page.history}>
								<Checkbox checked={history} onCheckedChange={setHistory} />
								{t("Show all agent messages and the change history")}
							</label>
						) : null}
						<Discussion
							issue={model}
							comments={history ? comments : conversation}
							activity={history ? activity : []}
							onChanged={load}
							created={model.isSet ? t("set created") : model.isReference ? t("reference created") : model.isAnimation ? t("animation created") : t("model created")}
							newestFirst
						/>
					</TabsContent>
				</Tabs>
			</div>
		</article>
	);
}

/** An asset of a set as it looks now, accepted right here whenever it waits for that. Its number and stage are there only
    until it is ready. */
function AssetCard({asset, load}: {asset: Model["assets"][number]; load: () => Promise<void>}) {
	const ws = useWorkspace();
	const {identifier, title, stage, questionId, reviewId} = asset;
	/** `of` is the version it was loaded for: a newer one is not accepted before its own picture is here. */
	const [shown, setShown] = useState<{of: string | null; picture: ReturnType<typeof modelPicture>}>();
	const [busy, setBusy] = useState(false);
	const picture = shown ? shown.picture : "loading";
	// An agent adds a version before it hands the asset on, so a new picture comes with a new stage.
	useEffect(() => {
		let stale = false;
		Promise.all([api.model(ws.slug, identifier), api.attachments(ws.slug, identifier)])
			.then(([{model}, {attachments}]) =>
				modelPicture(reviewId ? model.versions.filter(version => version.id === reviewId) : model.versions, attachments)
			)
			// The asset opens from its card and is accepted there without the picture too.
			.catch(() => undefined)
			.then(picture => {
				if (!stale) setShown({of: reviewId, picture});
			});
		return () => {
			stale = true;
		};
	}, [ws.slug, identifier, stage, reviewId]);

	const accept = async (versionId: string) => {
		setBusy(true);
		try {
			await api.acceptModel(ws.slug, identifier, versionId);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not accept the model.")), type: "error"});
		}
		announceIssuesChanged();
		// The button goes with the stage. After a refusal the agent may have shown a newer version.
		await load();
		setBusy(false);
	};

	return (
		<div {...sheet} className={page.asset}>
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
						{identifier} · {questionId ? t("Needs an answer") : modelStageNames[stage]}
					</span>
				) : null}
			</Link>
			{reviewId ? (
				<Button
					size="sm"
					disabled={busy || shown?.of !== reviewId}
					aria-label={stage === "references_review" ? t("Accept the references “{title}”", {title}) : t("Accept the model “{title}”", {title})}
					onClick={() => void accept(reviewId)}
				>
					<CheckIcon aria-hidden="true" strokeWidth={1.5} />
					{t("Accept")}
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
				{t("Sub-issues")}
			</h2>
			<p className={issueStyles.muted}>
				{t("{length} of {length2} done", {length: parts.filter(part => part.doneAt).length, length2: parts.length})}
			</p>
			<ol className={styles.stageList}>
				{parts.map(part => (
					<li key={part.number} className={styles.stageRow}>
						<div className={styles.stageHead}>
							<UserAvatar user={part.assignee} size="sm" />
							<span className={styles.stageName}>{part.title}</span>
							<span className={part.doneAt ? styles.out : issueStyles.muted}>{part.doneAt ? t("Done") : t("In progress")}</span>
						</div>
						<Collapsible>
							<CollapsibleTrigger className={styles.stageMore}>
								<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
								<span>
									{[part.assignee?.name ?? t("Agent disconnected"), part.model, part.result ? t("task and result") : t("task")]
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
	team,
	run,
	load,
	version,
	onShowLatest,
	onShowHistory,
}: {
	model: Model;
	team: TeamRole[];
	run: Run;
	load: () => Promise<void>;
	version?: ModelVersion;
	onShowLatest?: () => void;
	onShowHistory: () => void;
}) {
	const ws = useWorkspace();
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const act = async (change: () => Promise<{model: Model}>, fallback: string) => {
		setBusy(true);
		const done = await run(change, fallback);
		setBusy(false);
		return done;
	};
	const {stage, assignee} = model;
	/** The agent of this one, or of the build that ordered it. */
	const [replacing, setReplacing] = useState<"performer" | Build | null>(null);
	const replace = async () => {
		if (!model.buildIdentifier) return setReplacing("performer");
		try {
			setReplacing((await api.build(ws.slug, model.buildIdentifier)).build);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not load the agents of the project.")), type: "error"});
		}
	};
	const {steps, current} = modelSteps(stage, wayOf(team, model), model);
	const waiting = modelWaitsFor({...model, questionId: null}, ws.viewer.id);
	const agent = assignee?.name ?? t("The agent");
	const accept = (id: string, order?: AssetOrder) =>
		void act(() => api.acceptModel(ws.slug, model.identifier, id, order), t("Could not accept the version."));
	/** What is being saved or is in the project already can still be sent back, only there is nothing left to accept. */
	const accepted = stage === "saving" || stage === "saving_animation" || (stage === "saved" && !model.deletesAt)
		? model.versions.find(item => item.stage === (model.isAnimation ? "animating" : "modeling"))
		: undefined;
	const shown = version ?? accepted;
	const review = shown ? (
		<Review
			key={shown.id}
			version={shown.number}
			identifier={model.identifier}
			acceptLabel={stage === "source_review" ? t("This is the model") : model.isSet && model.variantOf && stage === "references_review" ? t("Accept and start the models") : undefined}
			placeholder={{
				brief: "",
				finding: t("How to recognize the right model and where to look for it"),
				motion_references: t("Which poses or phases of the motion to change"),
				animating: t("What to fix in the motion, speed, or transitions"),
				references: t("What to change in the images, sizes, or materials"),
				modeling: t("What to fix in the shape, textures, or animations"),
			}[shown.stage]}
			busy={busy}
			set={model.isSet && !model.variantOf ? model : undefined}
			onAccept={version ? order => accept(version.id, order) : undefined}
			onReturn={comment =>
				act(
					() => api.returnModel(ws.slug, model.identifier, comment),
					t("Could not send the changes. Your text is kept, try again.")
				)
			}
		/>
	) : null;

	const {undoTo} = model;
	const forAsker = t("The agent that asked for this looks at the pictures, so they do not wait for you.");
	const content: Record<ModelStage, {title: string; text: string; body?: ReactNode}> = {
		idea: {
			title: t("Hand the description over"),
			text: model.description.trim() ? t("Here is who does what. Agents start once you hand the description over.") : t("Describe what you need first."),
			body: (
				<StartWork
					// The team is read apart from the model, and with it the fields are others.
					key={team.length ? "team" : ""}
					model={model}
					team={team}
					busy={busy}
					onStart={order => void act(async () => {
						await api.updateModel(ws.slug, model.identifier, order);
						return api.submitModel(ws.slug, model.identifier);
					}, t("Could not hand the description over."))}
				/>
			),
		},
		brief: {
			title: t("{agent} is writing the task up", {agent}),
			text: t("The agent looks at the project and turns your description into a brief for those who draw and build. If something is unclear, it asks you."),
		},
		finding: {
			title: t("{agent} is looking for the model", {agent}),
			text: t("Check the snapshot and the file path when the agent sends them."),
		},
		source_review: {
			title: t("Is this the right model?"),
			text: t("Once you confirm it, the work on the movement starts. If it is a different model, say in the changes how to find the right one."),
			body: review,
		},
		motion_references: {
			title: t("{agent} is drawing the key poses", {agent}),
			text: model.requestedFor ? forAsker : t("You will be able to check the motion frame by frame before work on the animation starts."),
		},
		motion_review: {
			title: t("Review the motion references"),
			text: t("Once you confirm, the agent will animate the chosen model by these poses."),
			body: review,
		},
		animating: {
			title: t("{agent} is creating the animation", {agent}),
			text: t("The agent will send a video of the motion and the source file for review."),
		},
		animation_review: {
			title: t("Review the animation"),
			text: t("Watch the video. Once you confirm, the agent will save the animation in the project."),
			body: review,
		},
		saving_animation: {
			title: t("{agent} is saving the animation", {agent}),
			text: t("The file paths and the clip name will appear in the discussion. If the animation needs fixing, send it back and the agent will stop saving."),
			body: review,
		},
		references: {
			title: model.isSet ? t("{agent} is drawing the shared reference", {agent}) : t("{agent} is drawing references", {agent}),
			text: model.requestedFor ? forAsker
				: model.isSet && model.variantOf ? t("When the image is ready, you will review the new look of the models in the set.")
				: model.isSet ? t("When the image is ready, you will choose how many assets the set has and which ones.")
				: model.setIdentifier && !undoTo ? t("The agent draws this asset in the style of the set. Work on the model starts right after.")
				: model.automatic ? t("The assignee will check the images and build the model on its own.") : model.isReference ? t("The finished images and their description will come to you for review.") : t("The finished references and the model sheet will come to you for review."),
		},
		references_review: {
			title: model.isSet && !model.variantOf ? t("Choose what goes into the set") : t("Review the references"),
			text: model.isSet && model.variantOf ? t("Once you accept, agents will start all models of set {variantOf} in this look.", {variantOf: model.variantOf})
				: model.isSet ? t("Each asset will get a drawing of its own in this style, and then an agent will build it.")
				: model.isReference ? t("You can keep an accepted reference as it is or turn it into an issue, a 3D model, an asset set, or an animation.") : t("Once you accept, the agent will start building the model from these images."),
			body: review,
		},
		asset_plan: {
			title: t("{agent} is planning the set", {agent}),
			text: t("Assets in total: {assetCount}. The agent will write a task for each model in the shared style.", {assetCount: model.assetCount}),
			body: model.requestedAssets.length ? <ol>{model.requestedAssets.map((item, i) => <li key={i}>{item}</li>)}</ol> : null,
		},
		assets: {
			title: t("Assets in progress"),
			text: t("You can accept a finished model right on its card. To take a closer look or request changes, open it. The set is ready when every model is saved in the project."),
		},
		planning: {
			title: t("{agent} is splitting the work into sub-issues", {agent}),
			text: t("Each sub-issue will get its own agent. If there is nothing to split, the whole model goes straight into work."),
		},
		parts: {
			title: t("Agents are working on the sub-issues"),
			text: t("When all of them are done, an agent will put the model together. A comment restarts the ones that have stopped."),
		},
		modeling: {
			title: t("{agent} is building the model", {agent}),
			text: model.automatic ? t("The agent will save the finished model in the project right away.") : t("When the model is ready, the agent will show a 360° turnaround, basic animations, and shots from different sides."),
		},
		model_check: {
			title: t("{agent} is evaluating the model", {agent}),
			text: t("Seven agents will check the model independently. Their scores and notes will appear in the discussion. After two returns, you decide whether to accept the model."),
			body: version ? (
				<Button variant="outline" disabled={busy} onClick={() => accept(version.id)}>
					{t("Skip to manual review")}
				</Button>
			) : null,
		},
		model_review: {
			title: t("Review the model"),
			text: t("Once you accept, the agent will save the files in the project."),
			body: review,
		},
		saving: {
			title: t("{agent} is saving the model in the project", {agent}),
			text: t("The agent will write in the discussion where the files are. If the model needs fixing, send it back and the agent will stop saving."),
			body: review,
		},
		saved: model.isSet ? {
			title: t("The set is saved in the project"),
			text: t("The file paths are in the discussion of each model. You can also make the same models in a different look."),
			body: model.deletesAt ? null : <SetVariant model={model} />,
		} : model.isReference ? {
			title: t("The reference is ready"),
			text: t("You can keep it as it is or turn it into an issue, a 3D model, an asset set, or an animation."),
			body: model.deletesAt ? null : <ReferenceTurn model={model} team={team} onTurned={load} />,
		} : {
			title: model.isAnimation ? t("The animation is saved in the project") : t("The model is saved in the project"),
			text: [
				model.automatic ? t("The file path is in the model version.") : t("In the discussion, the agent gave the file path and explained how to use the files."),
				review ? t("If something is wrong, send it back: the agent will make a new version and replace the files in the project.") : "",
			].filter(Boolean).join(" "),
			body: (
				<div className={styles.verdict}>
					{model.automatic ? null : <Button size="sm" variant="outline" onClick={onShowHistory}>{t("Open discussion")}</Button>}
					{review}
				</div>
			),
		},
	};
	const {title, text, body} = content[stage];
	/** Whoever has a step of the way: the agent at work, a person at a review, or the one of the role whose turn it is. */
	const doer = (step: ModelStage, place: number) => {
		if (place === current) return assignee;
		if (step === "idea" || step.endsWith("_review")) return model.creator;
		if (model.performer && isMaking({stage: step, isReference: model.isReference})) return model.performer;
		const hands = stageRole(team, step)?.hands ?? [];
		return ws.member(hands[Number(model.identifier.split("-").pop()) % hands.length]?.agentId ?? "") ?? null;
	};
	const changeable = Boolean(model.buildIdentifier) || isMaking(model);
	const undo = undoTo ? modelUndo(stage, undoTo, model.isReference) : null;

	return (
		/* On a phone it lies over the page with a ground of its own, so its figures need a cast of their own. */
		<AtmosphereCast
			role="region"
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
					{current === steps.length ? t("All stages complete") : t("Stage {current} of {length}", {current: current + 1, length: steps.length})}
					<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				</CollapsibleTrigger>
				<CollapsibleContent className={page.route}>
					<StageBar label={model.isAnimation ? t("Animation stages") : model.isReference ? t("Reference stages") : t("Model stages")} steps={steps.map(item => modelStageNames[item])} current={current} faces={steps.map((item, place) => <UserAvatar key={item} user={doer(item, place)} size="sm" />)} />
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
								void act(() => api.undoModel(ws.slug, model.identifier, undoTo), t("Could not go back. Refresh the page."))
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
					{t("{versionTitle} · Version {number}", {versionTitle: versionTitles[version.stage], number: version.number})}
				</Button>
			) : null}
			{body ? <div hidden={Boolean(onShowLatest)}>{body}</div> : null}
			<StageNotes
				instructions={model.instructions}
				files={model.files}
				assignee={stage === "parts" ? null : assignee}
				setupSection={!assignee && stage !== "parts" && stage !== "assets" && stage !== "saved" ? "team" : undefined}
				projectId={model.project.id}
				asks={Boolean(model.questionId)}
				creating={Boolean(model.buildIdentifier)}
				onReplace={
					changeable && (assignee?.kind === "app" || !assignee)
						? () => void replace()
						: ws.isOwner && assignee?.kind === "app" && model.role
							? () => router.push(teamLink(ws.slug, model.project.id, model.role!.id))
							: undefined
				}
			/>
			{replacing === "performer" ? (
				<PerformerDialog
					model={model}
					team={team}
					onClose={() => {
						setReplacing(null);
						void load();
					}}
				/>
			) : replacing ? (
				<BuildAgentsDialog build={replacing} onClose={() => setReplacing(null)} />
			) : null}
		</AtmosphereCast>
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
				{t("Accept and create the set")}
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
	extra,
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
	/** What else to say about the changes, under their text. */
	extra?: ReactNode;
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
				<FieldLabel htmlFor={id}>{version === undefined ? t("Changes") : t("Changes to version {version}", {version})}</FieldLabel>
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
			{extra}
			{error ? <FieldError>{error}</FieldError> : null}
			<div className={issueStyles.formActions}>
				<Button size={version === undefined ? "default" : "sm"} disabled={busy || drafts.uploading || !text.trim()} onClick={() => void sendBack()}>
					{drafts.uploading ? t("Uploading files") : t("Send changes")}
				</Button>
				{version !== undefined ? (
					<Button size="sm" variant="ghost" disabled={busy || drafts.uploading} onClick={() => {
						setText("");
						setError(null);
						setEditing(false);
					}}>
						{t("Cancel")}
					</Button>
				) : text.trim() || drafts.uploading || !onAccept ? null : (
					<Button variant="outline" disabled={busy} onClick={() => onAccept()}>
						{t("Accept without changes")}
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
							{acceptLabel ?? t("Accept version {version}", {version})}
						</Button>
					)}
					<Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
						<PencilIcon aria-hidden="true" strokeWidth={1.5} />
						{onAccept ? t("Request changes") : t("Send back")}
					</Button>
				</div>
			</div>
			{editing ? corrections : null}
		</>
	);
}
