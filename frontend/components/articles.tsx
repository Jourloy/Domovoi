"use client";

import {BookOpenIcon, PlusIcon, RssIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {picked, sheet} from "@jourloy/00/cast/figures";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {Link, useRouter} from "@/components/navigation";
import {api, errorText, type ArticleBrief} from "@/lib/api";
import {articleStageNames, articleStageOrder, articleWaitsFor} from "@/lib/articles";
import {ago, count, formatDateTime} from "@/lib/format";
import {t} from "@/lib/language";
import {articleQuality, articleRoute, roleName, teamOf} from "@/lib/roles";
import {ArticleFields, settingsLike} from "./article-fields";
import {BlogDialog} from "./blog";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {UserAvatar, WaitingIcon} from "./icons";
import {KnowledgeDialog} from "./knowledge";
import {TeamButton} from "./models";
import {PageHeader} from "./page-header";
import {WhoDoesWhat} from "./performer";
import {SkillIcon} from "./skill-icon";
import {useRoles} from "./use-roles";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import draft from "./draft-files.module.css";
import issues from "./issues.module.css";
import own from "./articles.module.css";
import styles from "./videos.module.css";

export function ArticlesPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const [articles, setArticles] = useState<ArticleBrief[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [open, setOpen] = useState<"article" | "knowledge" | "blog" | null>(null);
	const close = useCallback(() => setOpen(null), []);

	const load = useCallback(async () => {
		try {
			setArticles((await api.articles(ws.slug, projectId)).articles);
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

	return (
		<>
			<PageHeader
				title={t("Articles")}
				description={t("Say what to write about. Agents find the facts, write the text and translate it. You read it and decide when it goes to the blog.")}
				actions={
					ws.isHuman ? (
						<>
							<TeamButton projectId={projectId} />
							<Button variant="outline" onClick={() => setOpen("knowledge")}>
								<BookOpenIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Knowledge")}
							</Button>
							{ws.isOwner ? (
								<Button variant="outline" onClick={() => setOpen("blog")}>
									<RssIcon aria-hidden="true" strokeWidth={1.5} />
									{t("Blog")}
								</Button>
							) : null}
							<Button disabled={!articles} onClick={() => setOpen("article")}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								{t("New article")}
							</Button>
						</>
					) : undefined
				}
			/>
			{!articles ? (
				failed ? (
					<Empty>
						<EmptyHeader>
							<EmptyTitle>{t("Could not load the articles")}</EmptyTitle>
							<EmptyDescription>{t("The service did not respond. Your articles are unchanged.")}</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button onClick={() => void load()}>{t("Try again")}</Button>
						</EmptyContent>
					</Empty>
				) : (
					<div className={issues.skeleton} aria-busy="true" aria-label={t("Loading articles")}>
						{[0, 1, 2, 3].map(row => (
							<Skeleton key={row} className={issues.skeletonRow} />
						))}
					</div>
				)
			) : articles.length ? (
				<section className={issues.view} aria-label={t("Articles")}>
					<ArticleList articles={articles} />
				</section>
			) : (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{t("No articles yet")}</EmptyTitle>
						<EmptyDescription>
							{t("Choose “New article” and write the topic. What agents should know about the project goes to “Knowledge”.")}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			)}
			{open === "article" && articles ? (
				<NewArticleDialog
					projectId={projectId}
					last={articles.reduce<ArticleBrief | undefined>((last, item) => (last && last.createdAt > item.createdAt ? last : item), undefined)}
					onClose={close}
				/>
			) : null}
			{open === "knowledge" ? <KnowledgeDialog projectId={projectId} onClose={close} /> : null}
			{open === "blog" ? <BlogDialog projectId={projectId} onClose={close} /> : null}
		</>
	);
}

function ArticleList({articles}: {articles: ArticleBrief[]}) {
	const ws = useWorkspace();
	const waits = (article: ArticleBrief) => articleWaitsFor(article, ws.viewer.id);
	const groups = [
		{key: "waiting", name: t("Waiting for you"), items: articles.filter(waits)},
		...articleStageOrder.map(stage => ({
			key: stage,
			name: articleStageNames[stage],
			items: articles.filter(article => article.stage === stage && !waits(article)),
		})),
	].filter(group => group.items.length > 0);
	return (
		<>
			<p className={issues.summary} role="status">{count(articles.length, ["article", "articles"])}</p>
			<div className={issues.list}>
				{groups.map(group => (
					<section key={group.key} {...sheet} className={issues.group} aria-labelledby={`articles-${group.key}`}>
						<div {...picked(group.key === "waiting")} className={`${issues.groupHeader} ${styles.groupHeader}`}>
							{group.key === "waiting" ? <WaitingIcon /> : null}
							<h2 id={`articles-${group.key}`} className={`${styles.groupName} ${issues.groupName}`}>{group.name}</h2>
							<span className={issues.groupCount}>{group.items.length}</span>
						</div>
						<ul className={issues.rows}>
							{group.items.map(article => (
								<li key={article.id} className={styles.row}>
									<span className={issues.identifier}>{article.identifier}</span>
									<Link href={`/w/${ws.slug}/article/${article.identifier}`} className={issues.title}>{article.title}</Link>
									<span className={styles.rowMeta}>
										{group.key === "waiting" ? (
											<span className={styles.rowStage}>{article.questionId ? t("Needs an answer") : articleStageNames[article.stage]}</span>
										) : null}
										<span className={issues.project}>{t("{minutes}\u00a0min", {minutes: article.minutes})}</span>
										<span className={own.codes}>{[article.language, ...article.languages].join(" ")}</span>
										{article.publishAt && article.stage !== "published" ? (
											<time dateTime={article.publishAt} className={styles.rowStage}>
												{t("Goes out {dateTime}", {dateTime: formatDateTime(article.publishAt)})}
											</time>
										) : (
											<time dateTime={article.stageAt} title={formatDateTime(article.stageAt)} className={issues.due}>{ago(article.stageAt)}</time>
										)}
										{article.role ? (
											<span className={styles.rowRole}><SkillIcon skill={article.role.skill} size={16} /> {roleName(article.role)}</span>
										) : null}
										<UserAvatar user={article.assignee ?? article.creator} size="sm" />
									</span>
								</li>
							))}
						</ul>
					</section>
				))}
			</div>
		</>
	);
}

function NewArticleDialog({projectId, last, onClose}: {projectId: string; last?: ArticleBrief; onClose: () => void}) {
	const ws = useWorkspace();
	const router = useRouter();
	const id = useId();
	const [roles] = useRoles();
	const [topic, setTopic] = useState("");
	const [settings, setSettings] = useState(() => settingsLike(last));
	const drafts = useDraftFiles({text: topic, onTextChange: setTopic, identifier: null});
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const team = roles ? teamOf(roles.roles, projectId) : null;

	/** An idea stays with its author until they start the work. */
	const create = async (start: boolean) => {
		const trouble = drafts.trouble ?? (topic.trim() ? null : t("Say what the article is about."));
		setError(trouble);
		if (trouble || drafts.uploading) return;
		setBusy(true);
		try {
			const {article} = await api.createArticle(ws.slug, {projectId, topic: drafts.finalText(), start, ...settings});
			announceIssuesChanged();
			router.push(`/w/${ws.slug}/article/${article.identifier}`);
		} catch (cause) {
			setError(errorText(cause, t("Could not create the article. Try again.")));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel={t("Close")}>
				<form
					className={app.createForm}
					noValidate
					onPaste={drafts.onPaste}
					onSubmit={(event: FormEvent) => {
						event.preventDefault();
						void create(true);
					}}
				>
					<DialogHeader>
						<DialogTitle>{t("New article")}</DialogTitle>
						<DialogDescription>{t("One field for everything. Agents come up with the title themselves.")}</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={`${id}-topic`}>{t("What to write about and how")}</FieldLabel>
						<Textarea
							ref={drafts.field}
							id={`${id}-topic`}
							className={drafts.dropping ? draft.dropping : undefined}
							value={topic}
							rows={7}
							autoFocus
							placeholder={t("For example, how to choose an office chair if you sit for eight hours a day. For people who work from home, simple words, no advertising. Compare three price ranges.")}
							onChange={event => setTopic(event.target.value)}
						/>
						<DraftFiles drafts={drafts} />
					</Field>
					<ArticleFields value={settings} team={team} onChange={setSettings} />
					{team ? (
						<WhoDoesWhat
							stops={articleRoute(team, {reviewPlan: settings.reviewPlan, translated: settings.languages.length > 0, pictures: settings.pictures})
								.filter(stop => stop.who !== "slot" && stop.key !== "start")}
							quality={articleQuality(team)}
							projectId={projectId}
						/>
					) : null}
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" disabled={busy || drafts.uploading} onClick={() => void create(false)}>
							{t("Save as an idea")}
						</Button>
						<Button type="submit" disabled={busy || drafts.uploading} aria-busy={busy || undefined}>
							{drafts.uploading ? t("Uploading files") : t("Start work")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
