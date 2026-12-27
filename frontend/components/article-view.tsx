"use client";

import {ChevronDownIcon, EllipsisIcon, SendIcon, SlidersHorizontalIcon, Trash2Icon, Undo2Icon} from "lucide-react";
import {useCallback, useEffect, useEffectEvent, useId, useRef, useState, type ReactNode} from "react";
import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {Button} from "@jourloy/00/cast/button";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {SelectBox} from "@jourloy/00/cast/select";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@jourloy/00/cast/tabs";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Popover, PopoverContent, PopoverTrigger} from "@jourloy/00/ui/popover";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {
	ApiError,
	api,
	errorText,
	type Activity,
	type Article,
	type ArticleSettings,
	type ArticleStage,
	type Comment,
	type TeamRole,
} from "@/lib/api";
import {languageName} from "@/lib/analytics";
import {articleConversation, articleStageNames, articleStartTab, articleSteps, articleUndo, articleWaitsFor, latestOf} from "@/lib/articles";
import {formatDateTime} from "@/lib/format";
import {issueNames} from "@/lib/issues";
import {t} from "@/lib/language";
import {articleRole, roleName, skilled, teamOf} from "@/lib/roles";
import {fromLocalInput, toLocalInput} from "@/lib/videos";
import {ArchiveNotice} from "./archive";
import {ArticleSettingsDialog} from "./article-fields";
import {Publications, Sources, Texts, Writing} from "./article-parts";
import {BlogDialog} from "./blog";
import {Confirm} from "./confirm";
import {announceIssuesChanged, deleteIssue, useIssuesChanged} from "./create-issue";
import {UserAvatar} from "./icons";
import {IssueMark} from "./issue-kind";
import {Discussion, Question, TextEditor} from "./issue-view";
import {ProjectMark} from "./label";
import {Review} from "./model-view";
import {StageBar, StageNotes, teamLink} from "./stage";
import {useRoles} from "./use-roles";
import {usePageProject, useWorkspace} from "./workspace";
import issueStyles from "./issue.module.css";
import page from "./model.module.css";
import own from "./articles.module.css";
import styles from "./videos.module.css";

type Loaded = {article: Article; comments: Comment[]; activity: Activity[]};
/** Sends a change of the article and shows the result; `false` when the API has refused it. */
export type Run = (change: () => Promise<{article: Article}>, fallback: string) => Promise<boolean>;

export function ArticleView({identifier}: {identifier: string}) {
	const ws = useWorkspace();
	const [state, setState] = useState<Loaded | "loading" | "missing" | "failed">("loading");
	const latest = useRef(0);
	usePageProject(typeof state === "object" ? state.article.project.id : undefined);

	const load = useCallback(async () => {
		const request = ++latest.current;
		try {
			const [{article}, {comments}, {activity}] = await Promise.all([
				api.article(ws.slug, identifier),
				api.comments(ws.slug, identifier),
				api.activity(ws.slug, identifier),
			]);
			if (request === latest.current) setState({article, comments, activity});
		} catch (cause) {
			if (request !== latest.current) return;
			const missing = cause instanceof ApiError && cause.status === 404;
			setState(current => (missing ? "missing" : typeof current === "object" ? current : "failed"));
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
			const {article} = await change();
			setState(current => (typeof current === "object" ? {...current, article} : current));
			announceIssuesChanged();
			return true;
		} catch (cause) {
			toast.add({title: errorText(cause, fallback), type: "error"});
			return false;
		}
	}, []);

	if (state === "loading") {
		return (
			<div className={issueStyles.skeleton} aria-busy="true" aria-label={t("Loading the article")}>
				<Skeleton className={issueStyles.skeletonTitle} />
				<Skeleton className={issueStyles.skeletonBody} />
			</div>
		);
	}
	if (state === "missing" || state === "failed") {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{state === "missing" ? t("Article not found") : t("Could not load the article")}</EmptyTitle>
					<EmptyDescription>
						{state === "missing" ? t("It was deleted, or the number has a typo.") : t("The service did not respond. The article is unchanged.")}
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					{state === "failed" ? <Button onClick={() => void load()}>{t("Try again")}</Button> : null}
					<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/projects`} />}>{t("To projects")}</Button>
				</EmptyContent>
			</Empty>
		);
	}
	return <ArticlePage state={state} run={run} load={load} />;
}

function ArticlePage({state, run, load}: {state: Loaded; run: Run; load: () => Promise<void>}) {
	const ws = useWorkspace();
	const router = useRouter();
	const {article, comments, activity} = state;
	const [roles] = useRoles();
	const team = teamOf(roles?.roles ?? [], article.project.id);
	const [tab, setTab] = useState<string | null>(null);
	const [history, setHistory] = useState(false);
	const [settings, setSettings] = useState(false);
	const question = comments.find(comment => comment.id === article.questionId);
	const conversation = articleConversation(comments, article.questionId);
	const {versions, facts, stage} = article;
	const first = articleStartTab(article);
	const active = tab ?? first;
	const publishes = article.publications.length > 0 || stage === "publication" || stage === "published";

	// The question banner and links from the desktop app both point to #comment-… .
	const openComment = useEffectEvent(() => {
		const {hash} = window.location;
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

	const patch = (change: Partial<ArticleSettings & {topic: string}>) =>
		run(() => api.updateArticle(ws.slug, article.identifier, change), t("Could not save the changes."));
	const section = `/w/${ws.slug}/articles?project=${article.project.id}`;
	const remove = async () => {
		try {
			await deleteIssue(ws.slug, article.identifier);
			toast.add({title: t("{issue} {identifier} deleted", {issue: issueNames.article, identifier: article.identifier})});
			router.replace(section);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not delete the issue.")), type: "error"});
		}
	};

	return (
		<article className={page.page} aria-labelledby="issue-title">
			<div className={page.header}>
				<nav className={page.crumbs} aria-label={t("Breadcrumbs")}>
					<Link href={section}>{t("Articles")}</Link>
					<span aria-hidden="true">/</span>
					<Link href={`/w/${ws.slug}/projects/${article.project.id}`}>
						<ProjectMark id={article.project.id} /> <span>{article.project.name}</span>
					</Link>
					<span aria-hidden="true">/</span>
					<IssueMark kind="article" />
					<span>{issueNames.article} · {article.identifier}</span>
				</nav>
				<Popover>
					<PopoverTrigger render={<Button variant="ghost" size="icon-sm" />} aria-label={t("Issue details")}>
						<EllipsisIcon aria-hidden="true" strokeWidth={1.5} />
					</PopoverTrigger>
					<PopoverContent align="end" aria-label={t("Issue details")} className={page.details}>
						<dl className={styles.props}>
							<dt>{t("Stage")}</dt>
							<dd>{articleStageNames[stage]}</dd>
							{article.assignee ? (
								<>
									<dt>{t("Responsible")}</dt>
									<dd className={styles.person}>
										<UserAvatar user={article.assignee} size="sm" />
										{article.assignee.name || t("Member")}
										{article.role ? ` · ${roleName(article.role)}` : ""}
									</dd>
								</>
							) : null}
							<dt>{t("Creator")}</dt>
							<dd>{article.creator.name || t("Member")}</dd>
							<dt>{t("Created")}</dt>
							<dd><time dateTime={article.createdAt}>{formatDateTime(article.createdAt)}</time></dd>
							<dt>{t("Updated")}</dt>
							<dd><time dateTime={article.updatedAt}>{formatDateTime(article.updatedAt)}</time></dd>
						</dl>
						<Confirm
							trigger={
								<Button variant="ghost" size="sm" className={issueStyles.danger}>
									<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
									{t("Delete article")}
								</Button>
							}
							title={t("Delete {identifier}?", {identifier: article.identifier})}
							description={t("The texts, sources, files and discussion will be gone for good. What is already in the blog stays there: take it off the blog first if you do not need it.")}
							action={t("Delete article")}
							onConfirm={() => void remove()}
						/>
					</PopoverContent>
				</Popover>
			</div>
			<div className={own.head}>
				<h1 id="issue-title" className={issueStyles.title}>{article.title}</h1>
				<p className={own.facts}>
					<span>{t("{minutes}\u00a0min", {minutes: article.minutes})}</span>
					<span>{[article.language, ...article.languages].map(languageName).join(", ")}</span>
					{article.publishAt && article.publishAt > article.updatedAt && stage !== "published" ? <span>{t("Goes out {dateTime}", {dateTime: formatDateTime(article.publishAt)})}</span> : null}
					<Button variant="ghost" size="sm" onClick={() => setSettings(true)}>
						<SlidersHorizontalIcon aria-hidden="true" strokeWidth={1.5} />
						{t("Edit")}
					</Button>
				</p>
			</div>
			{settings ? <ArticleSettingsDialog article={article} team={team} onSave={patch} onClose={() => setSettings(false)} /> : null}
			{article.deletesAt ? (
				<ArchiveNotice what={issueNames.article} kind="issues" id={article.id} name={article.title} deletesAt={article.deletesAt} />
			) : null}
			{question ? <Question question={question} identifier={article.identifier} /> : null}
			<div className={page.layout}>
				<Step article={article} team={team} run={run} onOpen={setTab} />
				<Tabs value={active} onValueChange={value => setTab(String(value))} className={page.tabs}>
					<TabsList variant="line" aria-label={t("Article materials")} className={page.tabList}>
						{latestOf(versions, "text") ? <TabsTrigger value="text">{t("Article")}</TabsTrigger> : null}
						{publishes ? <TabsTrigger value="publication">{t("On the blog")}</TabsTrigger> : null}
						{facts.length ? <TabsTrigger value="sources">{t("Sources")}{" "}<span>{article.sources.length}</span></TabsTrigger> : null}
						{latestOf(versions, "plan") ? <TabsTrigger value="plan">{t("Outline")}</TabsTrigger> : null}
						{latestOf(versions, "research") ? <TabsTrigger value="research">{t("Research")}</TabsTrigger> : null}
						<TabsTrigger value="topic">{t("Topic")}</TabsTrigger>
						<TabsTrigger value="discussion">{t("Discussion")}</TabsTrigger>
					</TabsList>
					<TabsContent value="text" keepMounted>
						<Texts article={article} run={run} />
					</TabsContent>
					<TabsContent value="publication">
						<Publications article={article} />
					</TabsContent>
					<TabsContent value="sources">
						<Sources article={article} />
					</TabsContent>
					<TabsContent value="plan" keepMounted>
						<Writing article={article} kind="plan" />
					</TabsContent>
					<TabsContent value="research" keepMounted>
						<Writing article={article} kind="research" />
					</TabsContent>
					<TabsContent value="topic" keepMounted>
						<TextEditor
							identifier={article.identifier}
							text={article.description}
							words={{
								label: t("What to write about and how"),
								empty: t("No topic yet."),
								add: t("Write the topic"),
								edit: t("Edit topic"),
								save: t("Save topic"),
								placeholder: t("What the article is about, who it is for, and how to write it. Markdown is supported."),
							}}
							onSave={topic => patch({topic})}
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
							issue={article}
							comments={history ? comments : conversation}
							activity={history ? activity : []}
							onChanged={load}
							created={t("article created")}
							newestFirst
						/>
					</TabsContent>
				</Tabs>
			</div>
		</article>
	);
}

/** What the current stage waits for and the buttons that end it. */
function Step({article, team, run, onOpen}: {article: Article; team: TeamRole[]; run: Run; onOpen: (tab: string) => void}) {
	const ws = useWorkspace();
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const act = async (change: () => Promise<{article: Article}>, fallback: string) => {
		setBusy(true);
		const done = await run(change, fallback);
		setBusy(false);
		return done;
	};
	const {stage, assignee, identifier, undoTo} = article;
	const {steps, current} = articleSteps(article, {
		checker: Boolean(skilled(team, "checker")),
		pictures: Boolean(articleRole(team, "pictures", article.pictures)),
	});
	const agent = assignee?.name ?? t("The agent");
	const waiting = articleWaitsFor({...article, questionId: null}, ws.viewer.id);
	const refused = article.publications.some(item => item.attempts > 0 && !item.retryAt);
	const plan = latestOf(article.versions, "plan");
	const text = latestOf(article.versions, "text", article.language);
	const accept = (versionId: string) =>
		void act(() => api.acceptArticle(ws.slug, identifier, versionId), t("Could not accept the version."));

	const content: Record<ArticleStage, {title: string; text: string; body?: ReactNode}> = {
		idea: {
			title: t("Hand the topic over"),
			text: t("Agents start once you hand it over. They find the facts first and then come to you with an outline or a text."),
			body: (
				<Button disabled={busy} onClick={() => void act(() => api.submitArticle(ws.slug, identifier), t("Could not hand the topic over."))}>
					<SendIcon aria-hidden="true" strokeWidth={1.5} />
					{t("Start work")}
				</Button>
			),
		},
		research: {
			title: t("{agent} is looking for facts", {agent}),
			text: t("An article of this length needs at least {n} source. The app opens each one and checks the quotes.|An article of this length needs at least {n} sources. The app opens each one and checks the quotes.", {n: article.minSources}),
		},
		plan: {
			title: t("{agent} is making the outline", {agent}),
			text: article.reviewPlan ? t("You will look at it before the text is written.") : t("The text is written by it right after, without your review."),
		},
		plan_review: {
			title: t("Look at the outline"),
			text: t("Is this the article you wanted? Changing the outline now is faster than rewriting the text later."),
			body: plan ? (
				<ReviewStep key={plan.id} article={article} version={plan.number} act={act} busy={busy} acceptLabel={t("Write by this outline")} places={["plan", "research"]} onAccept={() => accept(plan.id)} />
			) : null,
		},
		writing: {
			title: t("{agent} is writing the text", {agent}),
			text: t("About {from}–{to} words, only from the facts found.", {from: article.words[0], to: article.words[1]}),
		},
		check: {
			title: t("{agent} is checking the facts", {agent}),
			text: t("Each statement is compared with its source. A text with mistakes goes back, twice at most, and then you decide."),
		},
		pictures: {
			title: t("{agent} is working on the pictures", {agent}),
			text: t("After that the article comes to you."),
		},
		review: {
			title: t("Read the article"),
			text: article.languages.length
				? t("You can correct it right here. Once you accept, it is translated into the other languages.")
				: t("You can correct it right here. Nothing goes to the blog before you accept it."),
			body: text ? (
				<ReviewStep key={text.id} article={article} version={text.number} act={act} busy={busy} acceptLabel={t("Accept the article")} places={["writing", ...picturesOf(article, team), "plan", "research"]} onAccept={() => accept(text.id)} />
			) : null,
		},
		localization: {
			title: t("{agent} is translating", {agent}),
			text: t("Into: {list}. Domovoi checks that numbers, links and sources are in place.", {list: article.languages.map(languageName).join(", ")}),
			body: <PublishStep article={article} act={act} busy={busy} />,
		},
		publication: {
			title: refused ? t("The blog has not taken the article")
				: !article.blog ? t("The article is ready")
				: article.publishAt ? (article.publishAt > article.updatedAt ? t("The article waits for its time") : t("The article is on its way to the blog"))
				: t("When should it go out?"),
			text: !article.blog ? t("The project has no blog connected, so Domovoi has nowhere to send it.")
				: refused ? t("The reason is under “On the blog”. Once it is fixed, send the article again.")
				: article.publishAt ? t("It goes out by itself in every language.") : t("Publish it now or choose a time."),
			body: (
				<>
					<PublishStep article={article} act={act} busy={busy} />
					<SendBack article={article} team={team} act={act} busy={busy} />
				</>
			),
		},
		published: {
			title: t("The article is out"),
			text: article.publications.length ? t("Addresses and what search engines see are under “On the blog”.") : t("You have published it yourself."),
			body: (
				<div className={styles.verdict}>
					{article.publications.length ? (
						<>
							<Button variant="outline" size="sm" onClick={() => onOpen("publication")}>{t("Open pages")}</Button>
							<Withdraw article={article} act={act} busy={busy} />
						</>
					) : null}
					<SendBack article={article} team={team} act={act} busy={busy} />
				</div>
			),
		},
	};
	const {title, text: about, body} = content[stage];
	const doer = (step: ArticleStage, place: number) => {
		if (place === current && assignee) return assignee;
		const hands = articleRole(team, step, article.pictures)?.hands;
		if (!hands) return article.creator;
		return ws.member(hands[Number(identifier.split("-").pop()) % hands.length]?.agentId ?? "") ?? null;
	};
	const undo = undoTo ? articleUndo(undoTo) : null;

	return (
		/* On a phone it lies over the page with a ground of its own, so its figures need a cast of their own. */
		<AtmosphereCast role="region" className={page.step} aria-labelledby="step-title" data-review={stage === "review" || stage === "plan_review" ? "" : undefined}>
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
					<StageBar
						label={t("Article stages")}
						steps={steps.map(item => articleStageNames[item])}
						current={current}
						faces={steps.map((item, place) => <UserAvatar key={item} user={doer(item, place)} size="sm" />)}
					/>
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
							onConfirm={() => void act(() => api.undoArticle(ws.slug, identifier, undoTo), t("Could not go back. Refresh the page."))}
						/>
					) : null}
				</CollapsibleContent>
			</Collapsible>
			<div className={page.summary}>
				<strong id="step-title" className={page.stepTitle}>
					{waiting ? <span className={page.marker} aria-hidden="true" /> : null}
					{title}
				</strong>
				<p className={styles.stepText}>{about}</p>
			</div>
			{body ? <div className={own.stepBody}>{body}</div> : null}
			<StageNotes
				instructions={article.instructions}
				files={[]}
				assignee={assignee}
				setupSection={!assignee && stage !== "publication" && stage !== "published" ? "team" : undefined}
				projectId={article.project.id}
				asks={Boolean(article.questionId)}
				onReplace={
					ws.isOwner && assignee?.kind === "app" && article.role
						? () => router.push(teamLink(ws.slug, article.project.id, article.role!.id))
						: undefined
				}
			/>
		</AtmosphereCast>
	);
}

type Act = (change: () => Promise<{article: Article}>, fallback: string) => Promise<boolean>;

/** Accept it, or say what to change and what has to be done anew. */
function ReviewStep({article, version, places, acceptLabel, busy, act, onAccept}: {
	article: Article;
	version: number;
	/** The stages it can go back to, the usual one first. */
	places: ArticleStage[];
	acceptLabel?: string;
	busy: boolean;
	act: Act;
	onAccept?: () => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const [to, setTo] = useState(places[0]);
	const names: Partial<Record<ArticleStage, string>> = {
		localization: t("Fix the translations"),
		writing: t("Rewrite the text"),
		pictures: t("Change the pictures"),
		plan: t("Change the outline"),
		research: t("Find other facts"),
	};
	return (
		<Review
			version={version}
			identifier={article.identifier}
			acceptLabel={acceptLabel}
			placeholder={t("What is wrong and how it should be")}
			extra={
				<Field>
					<FieldLabel htmlFor={id}>{t("What to do")}</FieldLabel>
					<SelectBox id={id} size="sm" value={to} onChange={setTo} options={places.map(place => ({value: place, label: names[place] ?? place}))} />
				</Field>
			}
			busy={busy}
			onAccept={onAccept}
			onReturn={comment => act(() => api.returnArticle(ws.slug, article.identifier, comment, to), t("Could not send the changes. Your text is kept, try again."))}
		/>
	);
}

/** Whether there is a stage of pictures to go back to. */
const picturesOf = (article: Article, team: TeamRole[]): ArticleStage[] => (articleRole(team, "pictures", article.pictures) ? ["pictures"] : []);

/** An accepted article can still be sent back: a published one stays in the blog until the new text is ready. */
function SendBack({article, team, act, busy}: {article: Article; team: TeamRole[]; act: Act; busy: boolean}) {
	const text = latestOf(article.versions, "text", article.language);
	const places: ArticleStage[] = [...(article.languages.length ? ["localization" as const] : []), "writing", ...picturesOf(article, team), "plan", "research"];
	return text ? <ReviewStep key={text.id} article={article} version={text.number} places={places} act={act} busy={busy} /> : null;
}

/** When the article goes to the blog. */
function PublishStep({article, act, busy}: {article: Article; act: Act; busy: boolean}) {
	const ws = useWorkspace();
	const id = useId();
	const {identifier, publishAt} = article;
	const saved = toLocalInput(publishAt);
	const [when, setWhen] = useState(saved);
	const [shown, setShown] = useState(saved);
	const [connecting, setConnecting] = useState(false);
	// Somebody has chosen another time.
	if (shown !== saved) {
		setShown(saved);
		setWhen(saved);
	}
	const [now] = useState(() => Date.now());
	const publish = (at?: string) => void act(() => api.publishArticle(ws.slug, identifier, at), t("Could not publish the article."));
	if (!article.blog) {
		if (article.stage === "localization") return null;
		return (
			<div className={styles.verdict}>
				{ws.isOwner ? (
					<Button size="sm" onClick={() => setConnecting(true)}>{t("Connect the blog")}</Button>
				) : (
					<p className={styles.stepText}>{t("An owner of the workspace connects it in the “Articles” section.")}</p>
				)}
				<Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => api.finishArticle(ws.slug, identifier), t("Could not save. Try again."))}>
					{t("I have published it myself")}
				</Button>
				{connecting ? <BlogDialog projectId={article.project.id} onClose={() => setConnecting(false)} /> : null}
			</div>
		);
	}
	const at = fromLocalInput(when);
	const planned = Boolean(publishAt);
	const failing = article.publications.some(item => item.attempts > 0);
	// “Now” is a time too, set by the change that has just come.
	const due = planned && new Date(publishAt!).getTime() <= Math.max(now, new Date(article.updatedAt).getTime());
	return (
		<div className={styles.verdict}>
			{due && !failing ? null : (
				<Button size="sm" disabled={busy} onClick={() => publish()}>
					<SendIcon aria-hidden="true" strokeWidth={1.5} />
					{failing ? t("Send again") : t("Publish now")}
				</Button>
			)}
			{due ? null : (
				<Field>
					<FieldLabel htmlFor={id}>{t("Or choose a time")}</FieldLabel>
					<Input id={id} type="datetime-local" value={when} onChange={event => setWhen(event.target.value)} />
				</Field>
			)}
			{at && when !== saved ? (
				<Button size="sm" variant="outline" disabled={busy} onClick={() => publish(at)}>{t("Publish at this time")}</Button>
			) : null}
			{planned ? <Withdraw article={article} act={act} busy={busy} /> : null}
		</div>
	);
}

function Withdraw({article, act, busy}: {article: Article; act: Act; busy: boolean}) {
	const ws = useWorkspace();
	const withdraw = () => void act(() => api.withdrawArticle(ws.slug, article.identifier), t("Could not take the article off."));
	return article.publications.some(item => item.versionId) ? (
		<Confirm
			trigger={<Button size="sm" variant="ghost" className={issueStyles.danger} disabled={busy}>{t("Take it off the blog")}</Button>}
			title={t("Take the article off the blog?")}
			description={t("Its pages will stop opening in every language. The article stays here, and you can publish it again.")}
			action={t("Take it off the blog")}
			onConfirm={withdraw}
		/>
	) : (
		<Button size="sm" variant="ghost" disabled={busy} onClick={withdraw}>{t("Put it off")}</Button>
	);
}
