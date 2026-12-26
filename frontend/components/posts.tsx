"use client";

import {useSearchParams} from "next/navigation";
import {PlusIcon} from "lucide-react";
import {useCallback, useEffect, useState} from "react";
import {Button} from "@/components/cast/button";
import {sheet} from "@/components/cast/figures";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Link, usePathname, useRouter} from "@/components/navigation";
import {api, type Post} from "@/lib/api";
import {count} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {postStageNames, postStageOrder, reactionTotal} from "@/lib/posts";
import {useCreateIssue, useIssuesChanged} from "./create-issue";
import {PageHeader} from "./page-header";
import {postTime} from "./post-panel";
import {useTelegram} from "./telegram-channels";
import {usePageProject, useWorkspace} from "./workspace";
import app from "./app.module.css";
import issues from "./issues.module.css";
import videos from "./videos.module.css";

/** Posts of the workspace or of one project, by stage: what waits for a person first. */
export function PostsPage() {
	const ws = useWorkspace();
	const router = useRouter();
	const pathname = usePathname();
	const requested = useSearchParams().get("project");
	const project = ws.projects.find(item => item.id === requested);
	usePageProject(project?.id);
	const [posts, setPosts] = useState<Post[] | null>(null);
	const [failed, setFailed] = useState(false);
	const create = useCreateIssue();
	const newPost = () => create({kind: "post", projectId: project?.id ?? null});
	const {setup} = useTelegram();

	const load = useCallback(async () => {
		try {
			setPosts((await api.posts(ws.slug, project ? {projectId: project.id} : {})).posts);
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, [ws.slug, project]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load);

	const choose = (id: string) => router.replace(id ? `${pathname}?project=${encodeURIComponent(id)}` : pathname);
	const groups = postStageOrder
		.map(stage => {
			const items = (posts ?? []).filter(post => post.stage === stage);
			// The latest out first; the others go in the order of the API, by the time they are due.
			if (stage === "published") items.reverse();
			return {stage, items};
		})
		.filter(group => group.items.length);

	return (
		<>
			<title>{project ? t("Posts · {name} · Domovoi", {name: project.name}) : t("Posts · Domovoi")}</title>
			<PageHeader
				title={t("Posts")}
				description={t("Agents write Telegram posts in issues, you review and accept them. A post goes out right away or at the scheduled time.")}
				actions={
					<>
						<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/settings?tab=channels`} />}>
							{t("Telegram channels")}
						</Button>
						<Button onClick={newPost}>
							<PlusIcon aria-hidden="true" strokeWidth={1.5} />
							{t("New post")}
						</Button>
					</>
				}
			/>
			<section className={issues.view} aria-label={t("Posts")}>
				<div className={issues.toolbar}>
					<NativeSelect aria-label={t("Project")} value={project?.id ?? ""} onChange={event => choose(event.target.value)}>
						<NativeSelectOption value="">{t("All projects")}</NativeSelectOption>
						{ws.projects.map(item => (
							<NativeSelectOption key={item.id} value={item.id}>
								{item.name}
							</NativeSelectOption>
						))}
					</NativeSelect>
				</div>
				{setup && !setup.channels.length ? (
					<p className={app.muted}>
						{rich("No channels yet: you can write a post, but there is nowhere to publish it. Connect a bot and channels in the <a>Telegram settings</a>.", {a: text => <Link href={`/w/${ws.slug}/settings?tab=channels`}>{text}</Link>})}
					</p>
				) : null}
				{posts === null ? (
					failed ? (
						<Empty>
							<EmptyHeader>
								<EmptyTitle>{t("Could not load the posts")}</EmptyTitle>
								<EmptyDescription>{t("The service did not respond. Your posts are unchanged.")}</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button onClick={() => void load()}>{t("Try again")}</Button>
							</EmptyContent>
						</Empty>
					) : (
						<div className={issues.skeleton} aria-busy="true" aria-label={t("Loading posts")}>
							{[0, 1, 2, 3].map(row => (
								<Skeleton key={row} className={issues.skeletonRow} />
							))}
						</div>
					)
				) : posts.length === 0 ? (
					<Empty>
						<EmptyHeader>
							<EmptyTitle>{t("No posts yet")}</EmptyTitle>
							<EmptyDescription>{t("Describe what to write about and assign an agent: it will prepare the text and pictures.")}</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button onClick={newPost}>{t("New post")}</Button>
						</EmptyContent>
					</Empty>
				) : (
					<>
						<p className={issues.summary} role="status">
							{count(posts.length, ["post", "posts"])}
						</p>
						<div className={issues.list}>
							{groups.map(group => (
								<section key={group.stage} {...sheet} className={issues.group} aria-labelledby={`posts-${group.stage}`}>
									<div className={`${issues.groupHeader} ${videos.groupHeader}`}>
										<h2 id={`posts-${group.stage}`} className={`${videos.groupName} ${issues.groupName}`}>
											{postStageNames[group.stage]}
										</h2>
										<span className={issues.groupCount}>{group.items.length}</span>
									</div>
									<ul className={issues.rows}>
										{group.items.map(post => (
											<li key={post.issueId} className={videos.row}>
												<span className={issues.identifier}>{post.identifier}</span>
												<Link href={`/w/${ws.slug}/issue/${post.identifier}`} className={issues.title}>
													{post.title}
												</Link>
												<span className={videos.rowMeta}>
													{project || !post.project ? null : <span className={issues.project}>{post.project.name}</span>}
													<span className={issues.project}>
														{post.targets.length ? post.targets.map(target => target.title || (target.username ? "@" + target.username : t("Channel"))).join(", ") : t("No channels")}
													</span>
													<span className={issues.due}>{postTime(post)}</span>
													{post.targets.some(target => target.sentAt) ? <span className={issues.due}>{postNumbers(post)}</span> : null}
												</span>
											</li>
										))}
									</ul>
								</section>
							))}
						</div>
					</>
				)}
			</section>
		</>
	);
}

/** Reactions and comments of a post that went out, over all its channels. */
function postNumbers(post: Post) {
	const reactions = post.targets.reduce((sum, target) => sum + reactionTotal(target.reactions), 0);
	const comments = post.targets.reduce((sum, target) => sum + target.comments, 0);
	return `${count(reactions, ["reaction", "reactions"])}, ${count(comments, ["comment", "comments"])}`;
}
