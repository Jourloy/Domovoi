"use client";

import {ChevronDownIcon} from "lucide-react";
import {useEffect, useState} from "react";
import {
	Bar,
	BarChart,
	CartesianGrid,
	Cell,
	Line,
	LineChart,
	ReferenceLine,
	XAxis,
	YAxis,
} from "recharts";
import {Button} from "@/components/cast/button";
import {ChartContainer, ChartTooltip, ChartTooltipContent} from "@jourloy/00/ui/chart";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/cast/table";
import {Link} from "@/components/navigation";
import {api, type Analytics, type StatSource, type YoutubeChannel} from "@/lib/api";
import {
	additions,
	byLanguage,
	comparison,
	firstDays,
	firstDaysOf,
	isSplit,
	languageKey,
	languageName,
	steamLanguage,
	type Release,
	type Released,
} from "@/lib/analytics";
import {count, formatDateTime, formatDay, gamePlatformNames} from "@/lib/format";
import {inside, locale, rich, t} from "@/lib/language";
import {formatTick, formatValue, platformMetrics, shiftDay, type Metric} from "@/lib/stats";
import {platformNames} from "@/lib/videos";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./video-analytics.module.css";

export const format = (n: number | null | undefined) => n?.toLocaleString(locale()) ?? "—";
export const signed = (value: number, text: (value: number) => string = format) =>
	(value > 0 ? "+" : value < 0 ? "−" : "") + text(Math.abs(value));
export const inDays = (days: number) => count(days, ["day", "days"]);

const youtubeMetrics: Metric[] = [
	{id: "0", kind: "sum", get name() { return t("Views"); }},
	{id: "1", kind: "sum", get name() { return t("Likes"); }},
	{id: "2", kind: "sum", get name() { return t("Comments"); }},
	{id: "3", kind: "sum", get name() { return t("Shares"); }},
	{id: "4", kind: "sum", get name() { return t("Minutes watched"); }},
	{id: "5", kind: "sum", get name() { return t("New subscribers"); }},
];
const wishlist = platformMetrics.steam.find(metric => metric.id === "wishlist_adds")!;

/** The API gives the last 90 days of the game; an earlier release needs the history around its day. */
export const isOld = (day: string) =>
	shiftDay(day, -31) < shiftDay(new Date().toISOString().slice(0, 10), -90);

/** The game around the day of release, or null while it loads. */
function useGame(projectId: string, day: string, recent: StatSource[], revision: number) {
	const {slug} = useWorkspace();
	const old = isOld(day);
	const [history, setHistory] = useState<{day: string; sources: StatSource[] | null} | null>(null);
	useEffect(() => {
		if (!old) return;
		let active = true;
		api.projectStats(slug, projectId, day)
			.then(stats => {
				if (active) setHistory({day, sources: stats.sources});
			})
			.catch(() => {
				// A failed refresh keeps what is shown.
				if (active)
					setHistory(current => (current?.day === day ? current : {day, sources: null}));
			});
		return () => {
			active = false;
		};
	}, [old, day, slug, projectId, revision]);
	if (!old) return {sources: recent, failed: false};
	if (history?.day !== day) return {sources: null, failed: false};
	return {sources: history.sources, failed: history.sources === null};
}

/** Steam sends nothing for a day without sales, so a missing past day is zero there. */
function pointsOf(source: StatSource, metric: Metric, day: string, days: number) {
	const points = source.metrics[metric.id] ?? [];
	if (source.platform !== "steam" || (metric.id !== "units" && metric.id !== "revenue")) return points;
	const values = new Map(points);
	const today = new Date().toISOString().slice(0, 10);
	return Array.from({length: days * 2}, (_, i) => shiftDay(day, i - days))
		.filter(date => date < today)
		.map((date): [string, number] => [date, values.get(date) ?? 0]);
}

/** Why a publication has no numbers of YouTube; nothing when it has them. */
function reason(post: Released, channels: YoutubeChannel[]) {
	if (post.metrics?.length) return null;
	if (post.platform !== "youtube") return t("statistics are not collected");
	if (!post.channelId) return t("the video is not linked to a channel");
	if (channels.find(channel => channel.id === post.channelId)?.mine) return t("no data yet");
	return t("only the channel owner sees the statistics");
}

/** One video: how its languages did, then its views and the numbers of the game on the same days. */
export function VideoPerformance({
	projectId,
	release,
	all,
	sources: recent,
	channels,
	utm,
	days,
	language,
	revision,
	onLanguage,
	onSelect,
}: {
	projectId: string;
	release: Release;
	/** Every video of the project, to tell which of them came out on the same days. */
	all: Release[];
	sources: StatSource[];
	channels: YoutubeChannel[];
	utm: Analytics["utm"];
	days: number;
	language: string;
	revision: number;
	onLanguage: (language: string) => void;
	/** Absent on the page of the video: there the other videos are links. */
	onSelect?: (identifier: string) => void;
}) {
	const ws = useWorkspace();
	const groups = byLanguage(release.posts);
	const group = language ? groups.find(item => item.language === language) : undefined;
	const day = group?.day ?? release.day;
	const posts = group?.posts ?? release.posts;
	const {sources, failed} = useGame(projectId, release.day, recent, revision);
	const steam = sources?.find(
		source => source.platform === "steam" && source.metrics.wishlist_adds?.length
	);
	const links = new Map(utm?.rows.filter(row => row.postId).map(row => [row.postId, row.wishlists]));
	const linked = (items: Released[]) => {
		const found = items.flatMap(post => links.get(post.id) ?? []);
		return found.length ? found.reduce((sum, value) => sum + value, 0) : null;
	};
	const wishlists = (key: string, from: string) =>
		steam && comparison(additions(steam, key), from, days, "sum");
	// What is left of all players without the languages of the video: the rows add up, and a common rise is seen.
	const named = steam
		? groups
				.filter(item => isSplit(steam, item.language))
				.map(item => wishlists(item.language, release.day)!)
		: [];
	const everyone = wishlists("", release.day);
	const rest =
		everyone?.length && named.length && named.every(item => item.length === everyone.length)
			? {
					before: named.reduce((left, item) => left - item.before!, everyone.before!),
					after: named.reduce((left, item) => left - item.after!, everyone.after!),
				}
			: null;
	const rows = [
		...(groups.length > 1
			? [
					{
						key: "",
						language: "",
						name: t("All languages"),
						day: release.day,
						posts: release.posts,
						total: true,
					},
				]
			: []),
		...groups.map(item => ({...item, total: false})),
	];

	return (
		<>
			<div className={styles.table}>
				<Table aria-label={t("Metrics by language: {name}", {name: release.name})}>
					<TableHeader>
						<TableRow>
							<TableHead>{t("Language and channel")}</TableHead>
							<TableHead numeric>{t("Views")}</TableHead>
							<TableHead numeric>{t("Likes")}</TableHead>
							<TableHead numeric>{t("Subscribed")}</TableHead>
							{steam ? <TableHead numeric>{t("Wishlists: before → since release")}</TableHead> : null}
							{utm ? <TableHead numeric>{t("From the link")}</TableHead> : null}
						</TableRow>
					</TableHeader>
					<TableBody>
						{rows.map(row => {
							const views = firstDaysOf(row.posts, days);
							const change =
								row.total ||
								groups.length === 1 ||
								(steam && isSplit(steam, row.language))
									? wishlists(
											steam ? steamLanguage(steam, row, row.language) : "",
											row.day
										)
									: undefined;
							const current = row.total
								? !group
								: row.language === group?.language && Boolean(row.language);
							const selectable = groups.length > 1 && (row.total || Boolean(row.language));
							return (
								<TableRow
									key={row.key || "all"}
									data-state={selectable && current ? "selected" : undefined}
								>
									<TableCell>
										<div className={styles.language}>
											{selectable ? (
												<button
													type="button"
													className={styles.pick}
													aria-pressed={current}
													onClick={() => onLanguage(row.language)}
												>
													{row.name}
												</button>
											) : (
												<span className={styles.name}>{row.name}</span>
											)}
											{row.total
												? null
												: row.posts.map(post => (
														<span key={post.id} className={styles.channel}>
															{post.url ? (
																<a
																	href={post.url}
																	target="_blank"
																	rel="noopener noreferrer"
																>
																	{post.channel ??
																		platformNames[post.platform]}
																</a>
															) : (
																(post.channel ??
																platformNames[post.platform])
															)}
															{[
																row.day !== release.day
																	? formatDay(
																			post.publishedAt.slice(0, 10)
																		)
																	: null,
																reason(post, channels),
															]
																.filter(Boolean)
																.map(text => " · " + text)}
														</span>
													))}
										</div>
									</TableCell>
									{[0, 1, 5].map(index => (
										<TableCell
											key={index}
											numeric
											data-label={
												[t("Views"), t("Likes"), "", "", "", t("Subscribed")][index]
											}
										>
											{format(views?.totals[index])}
										</TableCell>
									))}
									{steam ? (
										<TableCell numeric data-label={t("Wishlists: before → since release")}>
											{change?.length ? (
												<Change before={change.before!} after={change.after!} />
											) : (
												"—"
											)}
										</TableCell>
									) : null}
									{utm ? (
										<TableCell numeric data-label={t("From the link")}>
											{format(linked(row.posts))}
										</TableCell>
									) : null}
								</TableRow>
							);
						})}
						{rest ? (
							<TableRow>
								<TableCell className={app.muted}>{t("Other Steam languages")}</TableCell>
								{[t("Views"), t("Likes"), t("Subscribed")].map(name => (
									<TableCell key={name} numeric data-label={name}>
										—
									</TableCell>
								))}
								<TableCell numeric data-label={t("Wishlists: before → since release")}>
									<Change before={rest.before} after={rest.after} />
								</TableCell>
								{utm ? (
									<TableCell numeric data-label={t("From the link")}>
										—
									</TableCell>
								) : null}
							</TableRow>
						) : null}
					</TableBody>
				</Table>
			</div>
			<Days
				key={release.identifier}
				posts={posts}
				day={day}
				days={days}
				language={group?.language ?? (groups.length === 1 ? groups[0].language : "")}
				sources={sources}
				failed={failed}
				projectId={projectId}
				others={all.filter(item => item.identifier !== release.identifier)}
				onSelect={onSelect}
			/>
			<Collapsible>
				<CollapsibleTrigger className={styles.more}>
					<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
					{t("How the metrics are counted")}
				</CollapsibleTrigger>
				<CollapsibleContent className={styles.stack}>
					<p className={app.muted}>
						{t("Views, likes, and subscribers cover the first {n} day, and the release day counts as the first one. YouTube data arrives two to three days late and its days follow Pacific Time, while Steam and Roblox use UTC.|Views, likes, and subscribers cover the first {n} days, and the release day counts as the first one. YouTube data arrives two to three days late and its days follow Pacific Time, while Steam and Roblox use UTC.", {n: days})}
					</p>
					{steam ? (
						<p className={app.muted}>
							{t("Steam counts wishlist additions by the language the player chose in Steam. A language row compares only those players, and the “All languages” row compares everyone. If a video was released in one language, the list also shows the change for that language. These numbers do not show where a player came from.{part}", {part: onSelect
								? t(" For videos older than two months, the change is shown only here and not in the list.")
								: null})}
						</p>
					) : null}
					{utm ? (
						<p className={app.muted}>
							{t("“From the link” is wishlist additions after a visit through the link in the video. Steam report period: {day} — {day2}", {day: formatDay(utm.start), day2: formatDay(utm.end)})}
						</p>
					) : steam ? (
						<p className={app.muted}>
							{rich("To see additions from the link in the video, upload a Steam report in <a>Videos → Analytics → Steam links</a>.", {a: text => <Link href={`/w/${ws.slug}/videos?project=${projectId}`}>{text}</Link>})}
						</p>
					) : null}
					{posts.some(post => post.refreshedAt) ? (
						<p className={app.muted}>
							{t("YouTube updated {dateTime}.", {dateTime: formatDateTime(
								posts
									.flatMap(post => post.refreshedAt ?? [])
									.sort()
									.at(-1)!
							)})}
						</p>
					) : null}
				</CollapsibleContent>
			</Collapsible>
		</>
	);
}

function Change({before, after}: {before: number; after: number}) {
	return (
		<>
			{format(before)} → {format(after)}{" "}
			<strong className={styles.delta}>{signed(after - before)}</strong>
		</>
	);
}

type Point = {day: string; value: number | null};

/** The same days twice, one chart under another: what the video got and what the game got. */
function Days({
	posts,
	day,
	days,
	language,
	sources,
	failed,
	projectId,
	others,
	onSelect,
}: {
	posts: Released[];
	day: string;
	days: number;
	language: string;
	sources: StatSource[] | null;
	failed: boolean;
	projectId: string;
	others: Release[];
	onSelect?: (identifier: string) => void;
}) {
	const {slug} = useWorkspace();
	const [index, setIndex] = useState(0);
	const [choice, setChoice] = useState("");
	const dates = Array.from({length: days * 2}, (_, i) => shiftDay(day, i - days));
	const total = firstDaysOf(posts, days);
	const views = new Map<string, number>();
	for (const post of posts) {
		firstDays(post.metrics, post.publishedAt, days)?.series.forEach((row, i) => {
			// The first Pacific day stands on the day of release, or a late video would start before it came out.
			const date = shiftDay(post.publishedAt.slice(0, 10), i);
			views.set(date, (views.get(date) ?? 0) + Number(row[index + 1]));
		});
	}
	const choices = (sources ?? []).flatMap(source =>
		platformMetrics[source.platform]
			.filter(metric => source.metrics[metric.id]?.length)
			.map(metric => ({source, metric, id: source.platform + "-" + metric.id}))
	);
	const target =
		choices.find(item => item.id === choice) ??
		choices.find(item => item.metric === wishlist) ??
		choices[0];
	const byPlayers = target?.metric === wishlist && isSplit(target.source, language);
	const change =
		target &&
		comparison(
			byPlayers
				? additions(target.source, language)
				: pointsOf(target.source, target.metric, day, days),
			day,
			days,
			target.metric.kind
		);
	const value = (amount: number) => formatValue(target.metric, amount);
	const delta = change?.length ? change.after! - change.before! : null;
	const range = (from: string, to: string) =>
		from === to ? formatDay(from) : formatDay(from) + " — " + formatDay(to);
	const length = change?.length || days;
	// Among players of one language only the videos in it matter.
	const near = others.flatMap(release => {
		const post = release.posts.find(
			item =>
				dates.includes(item.publishedAt.slice(0, 10)) &&
				(!byPlayers || languageKey(item.language ?? "") === language)
		);
		return post ? [{...release, day: post.publishedAt.slice(0, 10)}] : [];
	});
	const marks = [...new Set(near.map(release => release.day))].filter(date => date !== day);
	const youtube = youtubeMetrics[index];
	const game = target && {
		...target.metric,
		name: target.metric.kind === "total" ? t("{name}, change", {name: target.metric.name}) : target.metric.name,
	};
	const gameDays = change?.series.map(point => ({day: point.date, value: point.value})) ?? [];

	return (
		<>
			{total ? (
				<section className={styles.block} aria-label="YouTube">
					<div className={styles.blockHead}>
						<NativeSelect
							aria-label={t("YouTube metric")}
							value={index}
							onChange={event => setIndex(Number(event.target.value))}
						>
							{youtubeMetrics.map((metric, i) => (
								<NativeSelectOption key={metric.id} value={i}>
									{`YouTube · ${metric.name}`}
								</NativeSelectOption>
							))}
						</NativeSelect>
						<p className={styles.figure}>
							<strong>{format(total.totals[index])}</strong>{" "}
							{total.known < days
								? t("in {n} day, no data for the other days yet|in {n} days, no data for the other days yet", {n: total.known})
								: t("in the first {n} day|in the first {n} days", {n: days})}
						</p>
					</div>
					<DayChart
						metric={youtube}
						source="YouTube"
						points={dates.map(date => ({day: date, value: views.get(date) ?? null}))}
						release={day}
						marks={marks}
					/>
				</section>
			) : (
				<p className={app.muted}>
					{t("Views are available only for YouTube videos linked to a connected channel on the video page.")}
				</p>
			)}
			{target && change && game ? (
				<section className={styles.block} aria-label={gamePlatformNames[target.source.platform]}>
					<div className={styles.blockHead}>
						<NativeSelect
							aria-label={t("Game metric")}
							value={target.id}
							onChange={event => setChoice(event.target.value)}
						>
							{choices.map(item => (
								<NativeSelectOption key={item.id} value={item.id}>
									{gamePlatformNames[item.source.platform]} · {item.metric.name}
								</NativeSelectOption>
							))}
						</NativeSelect>
						<p className={styles.figure}>
							{byPlayers
								? t("Players with Steam in {languageName}", {languageName: languageName(language)})
								: language && target.metric === wishlist
									? t("All players: no breakdown by language yet")
									: language
										? t("All players: this metric has no breakdown by language")
										: t("All players")}
						</p>
					</div>
					<dl className={styles.comparison} aria-live="polite">
						<div>
							<dt>
								<i className={styles.before} aria-hidden="true" />
								{t("Before release")}
							</dt>
							<dd>{change.length ? value(change.before!) : "—"}</dd>
							<dd className={styles.note}>
								{range(shiftDay(day, -length), shiftDay(day, -1))}
							</dd>
						</div>
						<div>
							<dt>
								<i className={styles.after} aria-hidden="true" />{t("Since release")}
							</dt>
							<dd>{change.length ? value(change.after!) : "—"}</dd>
							<dd className={styles.note}>{range(day, shiftDay(day, length - 1))}</dd>
						</div>
						<div>
							<dt>{t("Difference")}</dt>
							<dd>{delta === null ? "—" : signed(delta, value)}</dd>
							<dd className={styles.note}>
								{delta !== null && change.before! > 0
									? signed(Math.round((delta / change.before!) * 100)) + "%"
									: target.metric.kind === "day"
										? t("on average per day")
										: " "}
							</dd>
						</div>
					</dl>
					{change.length < days ? (
						<p className={app.muted}>
							{change.length
								? t("There is no data for all {inDays}, so {inDays2} before the release are compared with as many since it.", {inDays: inDays(days), inDays2: inDays(change.length)})
								: t("Not enough data to compare yet: at least one day before the release and the release day are needed.")}
						</p>
					) : null}
					<DayChart
						metric={game}
						source={gamePlatformNames[target.source.platform]}
						points={gameDays}
						release={day}
						marks={marks}
					/>
				</section>
			) : (
				<p className={app.muted}>
					{failed ? (
						t("Could not load the history of the game. Refresh the page.")
					) : sources === null ? (
						t("Loading the history of the game…")
					) : sources.length ? (
						t("No game data for these days.")
					) : (
						<>
							{rich("To compare the video with Steam or Roblox, connect the game on the <a>project page</a>.", {a: text => <Link href={`/w/${slug}/projects/${projectId}`}>{text}</Link>})}
						</>
					)}
				</p>
			)}
			{near.length ? (
				<div className={styles.near}>
					<p className={app.muted}>
						{byPlayers ? t("Other videos in this language came out on the same days and could have affected the metrics of the game too. Their release days are marked on the charts with a dashed line.") : t("Other videos came out on the same days and could have affected the metrics of the game too. Their release days are marked on the charts with a dashed line.")}
					</p>
					<ul className={app.rows}>
						{near.map(release => (
							<li key={release.identifier} className={app.rowItem}>
								<span className={styles.nearDay}>{formatDay(release.day)}</span>
								{onSelect ? (
									<Button
										variant="link"
										size="sm"
										className={styles.nearName}
										onClick={() => onSelect(release.identifier)}
									>
										{release.name}
									</Button>
								) : (
									<Link href={`/w/${slug}/video/${release.identifier}`}>
										{release.name}
									</Link>
								)}
							</li>
						))}
					</ul>
				</div>
			) : null}
			<Collapsible>
				<CollapsibleTrigger className={styles.more}>
					<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
					{t("Values by day")}
				</CollapsibleTrigger>
				<CollapsibleContent>
					<Table aria-label={t("Values by day")}>
						<TableHeader>
							<TableRow>
								<TableHead>{t("Day")}</TableHead>
								{total ? <TableHead numeric>{youtube.name}</TableHead> : null}
								{game ? <TableHead numeric>{game.name}</TableHead> : null}
							</TableRow>
						</TableHeader>
						<TableBody>
							{dates.map((date, i) => (
								<TableRow key={date}>
									<TableCell>
										{formatDay(date)}
										{date === day ? t(" · release") : ""}
									</TableCell>
									{total ? (
										<TableCell numeric>{format(views.get(date))}</TableCell>
									) : null}
									{game ? (
										<TableCell numeric>
											{gameDays[i].value === null
												? "—"
												: value(gameDays[i].value!)}
										</TableCell>
									) : null}
								</TableRow>
							))}
						</TableBody>
					</Table>
				</CollapsibleContent>
			</Collapsible>
		</>
	);
}

/** Days before the release are muted, days from it are ink; both charts of a video have one scale of days. */
function DayChart({
	metric,
	source,
	points,
	release,
	marks,
}: {
	metric: Metric;
	source: string;
	points: Point[];
	release: string;
	marks: string[];
}) {
	const Plot = metric.kind === "day" ? LineChart : BarChart;
	return (
		<ChartContainer
			config={{value: {label: metric.name, color: "var(--chart-1)"}}}
			className={styles.chart}
		>
			<Plot
				accessibilityLayer
				syncId="video-days"
				aria-label={t("{source}: {name} by day before and after the release", {source, name: inside(metric.name)})}
				data={points}
				margin={{top: 20, right: 8, left: 0, bottom: 0}}
			>
				<CartesianGrid vertical={false} />
				<XAxis
					dataKey="day"
					tickLine={false}
					axisLine={false}
					tickMargin={8}
					minTickGap={24}
					tickFormatter={(day: string) => formatDay(day)}
				/>
				<YAxis
					tickLine={false}
					axisLine={false}
					tickMargin={8}
					width={64}
					domain={metric.kind === "day" ? ["auto", "auto"] : undefined}
					allowDecimals={Boolean(metric.unit)}
					tickFormatter={formatTick}
				/>
				{marks.map(day => (
					<ReferenceLine key={day} x={day} stroke="var(--a00-muted)" strokeDasharray="4 3" />
				))}
				<ReferenceLine
					x={release}
					position="start"
					stroke="var(--a00-signature)"
					strokeWidth={2}
					label={{value: t("Release##date"), position: "top", fontSize: 12, fill: "var(--a00-ink)"}}
				/>
				<ChartTooltip
					content={
						<ChartTooltipContent
							hideIndicator
							labelFormatter={(day: unknown) =>
								formatDay(String(day)) + (day === release ? t(" · release") : "")
							}
							formatter={(value: unknown) =>
								`${metric.name}: ${formatValue(metric, Number(value))}`
							}
						/>
					}
				/>
				{metric.kind === "day" ? (
					<Line
						dataKey="value"
						type="linear"
						stroke="var(--color-value)"
						strokeWidth={2}
						dot={false}
						connectNulls={false}
						isAnimationActive={false}
					/>
				) : (
					<Bar dataKey="value" maxBarSize={24} isAnimationActive={false}>
						{points.map(point => (
							<Cell
								key={point.day}
								fill={point.day < release ? "var(--chart-4)" : "var(--chart-1)"}
							/>
						))}
					</Bar>
				)}
			</Plot>
		</ChartContainer>
	);
}
