"use client";

import {ChevronDownIcon, SlidersHorizontalIcon, UnplugIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis} from "recharts";
import {Button} from "@/components/cast/button";
import {ChartContainer, ChartTooltip, ChartTooltipContent} from "@jourloy/00/ui/chart";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/cast/table";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type ClosedIssue, type Project, type ProjectStats as Stats, type ReleaseMarker, type StatPlatform, type StatSource} from "@/lib/api";
import {ago, formatDateTime, formatDay, gamePlatformNames} from "@/lib/format";
import {inside, t} from "@/lib/language";
import {collects, everyDay, formatTick, formatValue, platformMetrics, summary, type Metric} from "@/lib/stats";
import {platformNames} from "@/lib/videos";
import {Confirm} from "./confirm";
import {useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./project-stats.module.css";

const texts: Record<StatPlatform, {open: string; gamePlaceholder: string; keyName: string; keyHelp: string}> = {
	steam: {
		get open() { return t("Enter the game's Steam page to see players, reviews, and followers. A publisher key adds wishlists, sales, and revenue."); },
		gamePlaceholder: "https://store.steampowered.com/app/…",
		get keyName() { return t("Financial API Group key"); },
		get keyHelp() { return t("Needed for wishlists, sales, and revenue. In Steamworks, open Users & Permissions → Manage Groups, create a Financial API Group, and copy its Web API key."); },
	},
	roblox: {
		get open() { return t("Enter the game's Roblox page to see players, visits, favorites, and ratings. An Open Cloud key adds audience, revenue, retention, and session length."); },
		gamePlaceholder: "https://www.roblox.com/games/…",
		get keyName() { return t("Open Cloud key"); },
		get keyHelp() { return t("Needed for audience, revenue, retention, and session length. In Creator Dashboard, open API Keys, create a key with the universe-analytics system, and choose the game and the universe.analytics:read permission."); },
	},
};

/** Statistics of a game on the platforms the API can collect them from. Other projects have no such section. */
export function ProjectStats({project}: {project: Project}) {
	const ws = useWorkspace();
	const platforms = project.platforms.filter(collects);
	const shown = platforms.length > 0;
	const [stats, setStats] = useState<Stats | "loading" | "failed">("loading");
	const [editing, setEditing] = useState<StatPlatform | null>(null);

	const load = useCallback(async () => {
		if (!shown) return;
		try {
			setStats(await api.projectStats(ws.slug, project.id));
		} catch {
			// A failed refresh keeps what is shown.
			setStats(current => (typeof current === "object" ? current : "failed"));
		}
	}, [ws.slug, project.id, shown]);
	// Platforms that were just added may already have statistics.
	const key = platforms.join();
	useEffect(() => {
		void load();
	}, [load, key]);
	useIssuesChanged(load);

	if (!shown || stats === "loading") return null;

	const disconnect = async (platform: StatPlatform) => {
		try {
			await api.disconnectStats(ws.slug, project.id, platform);
			await load();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not disconnect the statistics.")), type: "error"});
		}
	};

	if (stats === "failed") {
		return (
			<section className={styles.stats} aria-labelledby="project-stats">
				<h2 id="project-stats" className={app.h2}>
					{t("Statistics")}
				</h2>
				<p className={app.muted}>{t("Could not load the statistics.")}</p>
				<Button variant="outline" className={styles.retry} onClick={() => void load()}>
					{t("Try again")}
				</Button>
			</section>
		);
	}

	return (
		<>
			{platforms.map(platform => (
				<PlatformStats
					key={platform}
					platform={platform}
					markers={stats.markers}
					closed={stats.closed}
					goals={stats.goals}
					source={stats.sources.find(item => item.platform === platform)}
					onEdit={() => setEditing(platform)}
				/>
			))}
			{editing ? (
				<ConnectDialog
					project={project}
					platform={editing}
					source={stats.sources.find(item => item.platform === editing)}
					keysAllowed={stats.keysAllowed}
					onClose={() => setEditing(null)}
					onDisconnect={() => {
						setEditing(null);
						void disconnect(editing);
					}}
					onSaved={saved => {
						setStats(saved);
						setEditing(null);
					}}
				/>
			) : null}
		</>
	);
}

/** One line of numbers; the chart and the values of a metric open under it on request. */
function PlatformStats({
	markers,
	closed,
	goals,
	platform,
	source,
	onEdit,
}: {
	platform: StatPlatform;
	source?: StatSource;
	markers?: ReleaseMarker[];
	closed?: ClosedIssue[];
	goals?: ClosedIssue[];
	onEdit: () => void;
}) {
	const id = useId();
	const [opened, setOpened] = useState<string | null>(null);
	const name = gamePlatformNames[platform];
	// The API counts days in UTC.
	const today = new Date().toISOString().slice(0, 10);
	const metrics = source?.metrics ?? {};
	const known = platformMetrics[platform].filter(metric => metrics[metric.id]?.length);
	const metric = known.find(item => item.id === opened);

	return (
		<section className={styles.stats} aria-labelledby={`${id}-title`}>
			<div className={styles.head}>
				<h2 id={`${id}-title`} className={app.h2}>
					{t("{name} statistics", {name})}
				</h2>
				{source ? (
					<p className={styles.about}>
						<a href={source.url} target="_blank" rel="noreferrer">
							{/* Roblox gives this instead of the name while the game is closed. */}
							{source.name === "[TITLE UNAVAILABLE]" ? t("Game page") : source.name}
						</a>
						{source.collectedAt ? (
							<>
								{t("· updated")}{" "}
								<time dateTime={source.collectedAt} title={formatDateTime(source.collectedAt)}>
									{ago(source.collectedAt)}
								</time>
							</>
						) : source.error ? null : (
							t(" · collecting the first data")
						)}
					</p>
				) : null}
				<div className={styles.actions}>
					{known.length ? (
						<Button
							variant="ghost"
							className={styles.toggle}
							aria-expanded={Boolean(metric)}
							aria-controls={metric ? `${id}-details` : undefined}
							onClick={() => setOpened(metric ? null : known[0].id)}
						>
							{t("Details")}
							<ChevronDownIcon aria-hidden="true" strokeWidth={1.5} />
						</Button>
					) : null}
					{source ? (
						<Button variant="ghost" size="icon" aria-label={t("Configure {name}", {name})} title={t("Configure")} onClick={onEdit}>
							<SlidersHorizontalIcon aria-hidden="true" strokeWidth={1.5} />
						</Button>
					) : (
						<Button variant="outline" aria-label={t("Connect {name}", {name})} onClick={onEdit}>
							{t("Connect")}
						</Button>
					)}
				</div>
			</div>
			{source ? null : <p className={app.muted}>{texts[platform].open}</p>}
			{source?.error ? (
				<p className={styles.warning} role="status">
					{source.error === "key"
						? t("{name} does not accept the saved key. Enter a new one in the settings.", {name})
						: t("{name} did not return all the data. Domovoi will try again within an hour.", {name})}
				</p>
			) : null}
			{known.length ? (
				<div className={styles.panel}>
					<div className={styles.metrics} role="group" aria-label={t("{name} metrics", {name})}>
						{known.map((item, index) => {
							const {value, note} = summary(item, metrics[item.id], today);
							const open = item.id === metric?.id;
							return (
								<button
									key={item.id}
									type="button"
									className={styles.metric}
									aria-expanded={open}
									aria-controls={open ? `${id}-details` : undefined}
									onClick={() => setOpened(open ? null : item.id)}
								>
									<span className={styles.note}>{item.name}</span>
									<span className={styles.numbers}>
										<span className={styles.value}>{value}</span>
										<span className={styles.note}>{note}</span>
									</span>
									{index === 0 ? <Sparkline values={everyDay(item, metrics[item.id], today)} /> : null}
								</button>
							);
						})}
					</div>
					{metric ? (
						<div id={`${id}-details`} className={styles.details}>
							<MetricChart
								metric={metric}
								days={everyDay(metric, metrics[metric.id], today)}
								platform={name}
								markers={markers}
								closed={closed}
								goals={goals}
							/>
						</div>
					) : null}
				</div>
			) : source?.collectedAt ? (
				<p className={app.muted}>{t("No data about the game yet.")}</p>
			) : null}
		</section>
	);
}

/** The shape of the main metric; its numbers are in the text beside and in the chart. */
export function Sparkline({values, scale}: {values: {value: number | null}[]; scale?: [number, number]}) {
	const known = values.flatMap(({value}, x) => (value === null ? [] : [{x, value}]));
	if (known.length < 2) return null;
	const [low, high] = scale ?? [Math.min(...known.map(item => item.value)), Math.max(...known.map(item => item.value))];
	const range = high - low;
	const points = known.map(({x, value}) => `${x},${range ? 1 - (value - low) / range : 0.5}`);
	return (
		<svg
			className={styles.sparkline}
			viewBox={`0 0 ${values.length - 1} 1`}
			preserveAspectRatio="none"
			aria-hidden="true"
		>
			<polyline points={points.join(" ")} vectorEffect="non-scaling-stroke" />
		</svg>
	);
}

/** One metric by day. What adds up is columns from zero; the rest is a line on its own scale. */
function MetricChart({
	metric,
	days,
	platform,
	markers = [],
	closed = [],
	goals = [],
}: {
	metric: Metric;
	days: {day: string; value: number | null}[];
	platform: string;
	markers?: ReleaseMarker[];
	closed?: ClosedIssue[];
	goals?: ClosedIssue[];
}) {
	const ws = useWorkspace();
	const syncId = useId();
	const events = markers.filter(item => days.some(({day}) => day === item.publishedAt.slice(0, 10)));
	const dates = [...new Set(events.map(item => item.publishedAt.slice(0, 10)))];
	const reached = goals.filter(item => days.some(({day}) => day === item.completedAt.slice(0, 10)));
	const goalDates = [...new Set(reached.map(item => item.completedAt.slice(0, 10)))];
	const done = new Map(days.map(({day}) => [day, [] as ClosedIssue[]]));
	for (const issue of closed) done.get(issue.completedAt.slice(0, 10))?.push(issue);
	const doneDays = days.map(({day}) => ({day, closed: done.get(day)?.length ?? 0}));
	const issues = [...done.values()].flat();
	const busiest = Math.max(...doneDays.map(item => item.closed));
	if (days.length < 2) return <p className={app.muted}>{t("The chart will appear when there is data for two days.")}</p>;

	const Plot = metric.kind === "sum" ? BarChart : LineChart;
	const label = t("{platform}: {name} by day", {platform, name: inside(metric.name)});
	return (
		<figure className={styles.figure}>
			<figcaption className={styles.caption}>{t("{name} by day", {name: metric.name})}</figcaption>
			<ChartContainer config={{value: {label: metric.name, color: "var(--chart-1)"}}} className={styles.chart}>
				<Plot accessibilityLayer syncId={syncId} aria-label={label} data={days} margin={{top: 8, right: 24, left: 0, bottom: 0}}>
					<CartesianGrid vertical={false} />
					<XAxis
						dataKey="day"
						scale="band"
						tickLine={false}
						axisLine={false}
						tickMargin={8}
						minTickGap={32}
						tickFormatter={(day: string) => formatDay(day)}
					/>
					<YAxis
						tickLine={false}
						axisLine={false}
						tickMargin={8}
						width={64}
						domain={metric.kind === "sum" ? undefined : ["auto", "auto"]}
						allowDecimals={Boolean(metric.unit)}
						tickFormatter={formatTick}
					/>
					{dates.map(day => (
						<ReferenceLine
							key={day}
							x={day}
							stroke="var(--a00-muted)"
							strokeDasharray="4 3"
							strokeWidth={1}
						/>
					))}
					{goalDates.map(day => (
						<ReferenceLine key={`goal-${day}`} x={day} stroke="var(--a00-signature)" strokeWidth={2} />
					))}
					<ChartTooltip
						content={
							<ChartTooltipContent
								hideIndicator
								labelFormatter={(day: unknown) => (
									<DayEvents
										day={String(day)}
										videos={events.filter(item => item.publishedAt.startsWith(String(day)))}
										issues={done.get(String(day)) ?? []}
										goals={reached.filter(item => item.completedAt.startsWith(String(day)))}
									/>
								)}
								formatter={(value: unknown) => formatValue(metric, Number(value))}
							/>
						}
					/>
					{metric.kind === "sum" ? (
						<Bar dataKey="value" fill="var(--color-value)" maxBarSize={24} isAnimationActive={false} />
					) : (
						<Line
							dataKey="value"
							type="linear"
							stroke="var(--color-value)"
							strokeWidth={2}
							dot={false}
							connectNulls
							isAnimationActive={false}
						/>
					)}
				</Plot>
			</ChartContainer>
			{issues.length ? (
				<ChartContainer config={{closed: {label: t("Issues closed"), color: "var(--a00-muted)"}}} className={styles.lane}>
					<BarChart
						syncId={syncId}
						aria-label={t("Issues closed by day")}
						data={doneDays}
						margin={{top: 4, right: 24, left: 0, bottom: 0}}
					>
						<XAxis dataKey="day" hide />
						<YAxis
							tickLine={false}
							axisLine={false}
							tickMargin={8}
							width={64}
							allowDecimals={false}
							domain={[0, busiest]}
							ticks={[busiest]}
							interval={0}
						/>
						<ChartTooltip content={() => null} />
						<Bar dataKey="closed" fill="var(--color-closed)" maxBarSize={24} isAnimationActive={false} />
					</BarChart>
				</ChartContainer>
			) : null}
			{issues.length || events.length || reached.length ? (
				<ul className={styles.legend}>
					{reached.length ? (
						<li>
							<span className={styles.reached} aria-hidden="true" />
							{t("Goal reached")}
						</li>
					) : null}
					{issues.length ? (
						<li>
							<span className={styles.closed} aria-hidden="true" />
							{t("Closed issues")}
						</li>
					) : null}
					{events.length ? (
						<li>
							<span className={styles.published} aria-hidden="true" />
							{t("Video published")}
						</li>
					) : null}
				</ul>
			) : null}
			{reached.length ? (
				<Collapsible>
					<CollapsibleTrigger className={styles.more}>
						<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
						{t("Goals reached in this period ({length})", {length: reached.length})}
					</CollapsibleTrigger>
					<CollapsibleContent>
						<ul className={app.rows}>
							{reached.toReversed().map(item => (
								<li className={app.rowItem} key={item.identifier}>
									{formatDay(item.completedAt.slice(0, 10))}
									<Link href={`/w/${ws.slug}/issue/${item.identifier}`}>
										{item.identifier} {item.title}
									</Link>
								</li>
							))}
						</ul>
					</CollapsibleContent>
				</Collapsible>
			) : null}
			{issues.length ? (
				<Collapsible>
					<CollapsibleTrigger className={styles.more}>
						<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
						{t("Issues closed in this period ({length})", {length: issues.length})}
					</CollapsibleTrigger>
					<CollapsibleContent>
						<ul className={`${app.rows} ${styles.values}`}>
							{issues.toReversed().map(item => (
								<li className={app.rowItem} key={item.identifier}>
									{formatDay(item.completedAt.slice(0, 10))}
									<Link href={`/w/${ws.slug}/issue/${item.identifier}`}>
										{item.identifier} {item.title}
									</Link>
								</li>
							))}
						</ul>
					</CollapsibleContent>
				</Collapsible>
			) : null}
			{events.length ? (
				<Collapsible>
					<CollapsibleTrigger className={styles.more}>
						<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
						{t("Videos published in this period ({length})", {length: events.length})}
					</CollapsibleTrigger>
					<CollapsibleContent>
						<ul className={app.rows}>
							{events.map((item, index) => (
								<li className={app.rowItem} key={index}>
									{formatDay(item.publishedAt.slice(0, 10))} · {item.channel ?? platformNames[item.platform]}
									<Link href={`/w/${ws.slug}/video/${item.identifier}`}>{item.name}</Link>
								</li>
							))}
						</ul>
					</CollapsibleContent>
				</Collapsible>
			) : null}
			<Collapsible>
				<CollapsibleTrigger className={styles.more}>
					<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
					{t("Values by day")}
				</CollapsibleTrigger>
				<CollapsibleContent>
					<div className={styles.values}>
						<Table aria-label={label}>
							<TableHeader>
								<TableRow>
									<TableHead>{t("Day")}</TableHead>
									<TableHead numeric>{metric.name}</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{days.toReversed().map(({day, value}) => (
									<TableRow key={day}>
										<TableCell>{formatDay(day)}</TableCell>
										<TableCell numeric>{value === null ? t("No data") : formatValue(metric, value)}</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</div>
				</CollapsibleContent>
			</Collapsible>
		</figure>
	);
}

const NAMED = 3;

/** What happened on a day of the chart, in its tooltip. */
function DayEvents({day, videos, issues, goals}: {day: string; videos: ReleaseMarker[]; issues: ClosedIssue[]; goals: ClosedIssue[]}) {
	const more = issues.length - NAMED;
	return (
		<span className={styles.events}>
			<span>{formatDay(day)}</span>
			{goals.map(item => (
				<span key={item.identifier}>{t("Goal reached: {title}", {title: item.title})}</span>
			))}
			{videos.map((item, index) => (
				<span key={index}>
					{t("Video: {name}, {channel}", {name: item.name, channel: item.channel ?? platformNames[item.platform]})}
				</span>
			))}
			{issues.length ? (
				<span>
					{t("Closed: {n} issue|Closed: {n} issues", {n: issues.length})}
					{issues.slice(0, NAMED).map(item => (
						<span key={item.identifier}>{item.title}</span>
					))}
					{more > 0 ? <span>{t("and {more} more", {more})}</span> : null}
				</span>
			) : null}
		</span>
	);
}

function ConnectDialog({
	project,
	platform,
	source,
	keysAllowed,
	onClose,
	onDisconnect,
	onSaved,
}: {
	project: Project;
	platform: StatPlatform;
	source?: StatSource;
	keysAllowed: boolean;
	onClose: () => void;
	onDisconnect: () => void;
	onSaved: (stats: Stats) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const [game, setGame] = useState(source?.url ?? "");
	const [key, setKey] = useState("");
	const [forget, setForget] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const text = texts[platform];

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			const change = forget ? {key: null} : key.trim() ? {key: key.trim()} : {};
			onSaved(await api.connectStats(ws.slug, project.id, platform, {game, ...change}));
		} catch (cause) {
			setError(errorText(cause, t("Could not save. Try again.")));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel={t("Close")}>
				<form className={app.createForm} onSubmit={submit} noValidate>
					<DialogHeader>
						<DialogTitle>{t("{gamePlatform} statistics", {gamePlatform: gamePlatformNames[platform]})}</DialogTitle>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={`${id}-game`}>{t("Game page")}</FieldLabel>
						<Input
							id={`${id}-game`}
							value={game}
							placeholder={text.gamePlaceholder}
							autoComplete="off"
							autoFocus
							onChange={event => setGame(event.target.value)}
						/>
						{source ? (
							<FieldDescription>{t("If you enter another game, the metrics and the key of the previous one are deleted.")}</FieldDescription>
						) : null}
					</Field>
					{keysAllowed ? (
						<Field>
							<FieldLabel htmlFor={`${id}-key`}>{t("{keyName}, optional", {keyName: text.keyName})}</FieldLabel>
							<Input
								id={`${id}-key`}
								type="password"
								value={key}
								placeholder={source?.hasKey ? t("Key saved. Enter a new one to replace it") : undefined}
								autoComplete="new-password"
								disabled={forget}
								aria-describedby={`${id}-key-help`}
								onChange={event => setKey(event.target.value)}
							/>
							<FieldDescription id={`${id}-key-help`}>
								{t("{keyHelp} The key is stored encrypted, and every member of the workspace can see the metrics.", {keyHelp: text.keyHelp})}
							</FieldDescription>
						</Field>
					) : null}
					{source?.hasKey ? (
						<label className={styles.forget} htmlFor={`${id}-forget`}>
							<Checkbox id={`${id}-forget`} checked={forget} onCheckedChange={setForget} />
							{t("Delete the saved key")}
						</label>
					) : null}
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						{source ? (
							<Confirm
								trigger={
									<Button type="button" variant="ghost" className={styles.disconnect}>
										<UnplugIcon aria-hidden="true" strokeWidth={1.5} />
										{t("Disconnect")}
									</Button>
								}
								title={t("Disconnect {gamePlatform} statistics?", {gamePlatform: gamePlatformNames[platform]})}
								description={t("The collected metrics and the saved key will be deleted. This cannot be undone.")}
								action={t("Disconnect")}
								onConfirm={onDisconnect}
							/>
						) : null}
						<Button type="button" variant="outline" onClick={onClose}>
							{t("Cancel")}
						</Button>
						<Button type="submit" disabled={busy || !game.trim()} aria-busy={busy || undefined}>
							{source ? t("Save") : t("Connect")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
