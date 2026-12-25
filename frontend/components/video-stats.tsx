"use client";

import {useCallback, useEffect, useState} from "react";
import {api, type Analytics, type Project, type Video} from "@/lib/api";
import {youtubeDays} from "@/lib/analytics";
import {formatDay} from "@/lib/format";
import {t} from "@/lib/language";
import {everyDay, shiftDay, summary, type Metric} from "@/lib/stats";
import {dayOf, isLate, isOut, toLocalInput, waitsFor} from "@/lib/videos";
import {useIssuesChanged} from "./create-issue";
import {Sparkline} from "./project-stats";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./project-stats.module.css";

const views: Metric = {id: "views", get name() { return t("YouTube views"); }, kind: "sum"};
const subscribers: Metric = {id: "subscribers", get name() { return t("New subscribers"); }, kind: "sum"};

/**
 * The videos of a project in one line of numbers: how they do on YouTube, then how the work on them goes.
 * `frame` puts the section around them. Without YouTube numbers, which only the channel owner gets, neither shows.
 */
export function VideoStats({project, frame}: {project: Project; frame: (stats: React.ReactNode) => React.ReactNode}) {
	const ws = useWorkspace();
	const [data, setData] = useState<{videos: Video[]; posts: Analytics["posts"]} | "loading" | "failed">("loading");

	const load = useCallback(async () => {
		try {
			const [videos, {posts}] = await Promise.all([api.videos(ws.slug, project.id), api.videoAnalytics(ws.slug, project.id)]);
			setData({videos, posts});
		} catch {
			// A failed refresh keeps what is shown.
			setData(current => (typeof current === "object" ? current : "failed"));
		}
	}, [ws.slug, project.id]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load);

	if (data === "loading") return null;
	if (data === "failed") return frame(<p className={app.muted}>{t("Could not load video statistics.")}</p>);
	const {videos, posts} = data;
	const viewed = youtubeDays(posts, 1);
	if (!viewed.length) return null;

	const today = new Date().toISOString().slice(0, 10);
	const monthAgo = shiftDay(today, -30);
	const lately = viewed.filter(([day]) => day >= monthAgo);
	const published = videos.filter(video => video.imported ? isOut(video) : video.stage === "published");
	const fresh = published.filter(video => video.posts.some(post => post.publishedAt && post.publishedAt >= monthAgo));
	const ideas = videos.filter(video => video.stage === "idea").length;
	const inProgress = videos.filter(video => !video.imported && video.stage !== "published" && video.stage !== "idea").length;
	const waiting = videos.filter(video => waitsFor(video, ws.viewer.id)).length;
	const next = videos
		.filter(video => !isOut(video) && video.publishAt)
		.sort((a, b) => Date.parse(a.publishAt!) - Date.parse(b.publishAt!))[0];

	return frame(
		<div className={styles.panel}>
			<dl className={styles.metrics}>
				<Cell name={views.name} {...summary(views, viewed, today)}>
					{/* YouTube is a few days late: the line ends at its last day, not at zero. */}
					{lately.length ? <Sparkline values={everyDay(views, lately, lately[lately.length - 1][0])} /> : null}
				</Cell>
				<Cell name={subscribers.name} {...summary(subscribers, youtubeDays(posts, 6), today)} />
				<Cell name={t("Published")} value={published.length} note={fresh.length ? t("{length} in 30 days", {length: fresh.length}) : ""} />
				<Cell name={t("In progress")} value={inProgress} note={ideas ? t("ideas: {ideas}", {ideas}) : ""} />
				<Cell name={t("Waiting for you")} value={waiting} />
				{next ? (
					<Cell
						name={isLate(next) ? t("Release overdue") : t("Next release")}
						value={formatDay(dayOf(new Date(next.publishAt!)))}
						note={toLocalInput(next.publishAt).slice(11)}
					/>
				) : null}
			</dl>
		</div>
	);
}

function Cell({name, value, note, children}: {name: string; value: string | number; note?: string; children?: React.ReactNode}) {
	return (
		<div className={`${styles.metric} ${styles.still}`}>
			<dt className={styles.note}>{name}</dt>
			<dd className={styles.numbers}>
				<span className={styles.value}>{value}</span>
				{note ? <span className={styles.note}>{note}</span> : null}
			</dd>
			{children}
		</div>
	);
}
