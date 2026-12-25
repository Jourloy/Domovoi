"use client";

import {ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon} from "lucide-react";
import {useCallback, useRef, useState, type CSSProperties, type KeyboardEvent} from "react";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {Button} from "@jourloy/00/ui/button";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from "@jourloy/00/ui/popover";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@jourloy/00/ui/table";
import {ToggleGroup, ToggleGroupItem} from "@jourloy/00/ui/toggle-group";
import {Tooltip, TooltipContent, TooltipTrigger} from "@jourloy/00/ui/tooltip";
import {Link} from "@/components/navigation";
import {api, type EndedRun, type RunDay} from "@/lib/api";
import {count, formatDay, today} from "@/lib/format";
import {perLanguage, t} from "@/lib/language";
import {
	agentRows,
	calendarDays,
	calendarStart,
	hourTicks,
	level,
	runHref,
	shiftDay,
	spanOf,
	type ActivityMetric,
	type Bar,
} from "@/lib/run-activity";
import {formatDuration, formatTokens, runKindNames} from "@/lib/runs";
import {UserAvatar} from "./icons";
import {Failed, useLoaded} from "./run-stats";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./run-activity.module.css";

const runsText = (value: number) => count(value, ["run", "runs"]);
const tokensText = (value: number) => t("{tokens}\u00a0tokens", {tokens: formatTokens(value)});
const clock = perLanguage(locale => new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hourCycle: "h23"}));
const monthName = perLanguage(locale => new Intl.DateTimeFormat(locale, {month: "short"}));
const weekday = perLanguage(locale => new Intl.DateTimeFormat(locale, {weekday: "long"}));
const dateOf = (day: string) => new Date(`${day}T00:00`);
const lasted = (run: EndedRun) => new Date(run.endedAt).getTime() - new Date(run.startedAt).getTime();
const what = (run: EndedRun) =>
	run.kind === "analysis" ? t("Analysis") : run.title ? `${run.issue} ${run.title}` : run.issue;

/** Half a year by day, and the runs of the chosen day or of the last 24 hours along the clock. */
export function RunActivity() {
	const {slug} = useWorkspace();
	const [now, setNow] = useState(() => new Date());
	const [day, setDay] = useState<string | null>(null);
	const load = useCallback(
		() =>
			api
				.runDays(
					slug,
					calendarStart(now).toISOString(),
					Intl.DateTimeFormat().resolvedOptions().timeZone
				)
				.then(({days}) => calendarDays(days, now)),
		[slug, now]
	);
	const {data, retry} = useLoaded(load);

	return (
		<>
			<Calendar data={data} retry={retry} day={day} onPick={setDay} />
			<Timeline
				day={day}
				now={now}
				onPick={next => {
					setDay(next);
					// The last 24 hours are counted from the click.
					if (!next) setNow(new Date());
				}}
			/>
		</>
	);
}

function Calendar({
	data,
	retry,
	day,
	onPick,
}: {
	data: RunDay[] | "failed" | null;
	retry: () => void;
	day: string | null;
	onPick: (day: string) => void;
}) {
	const [metric, setMetric] = useState<ActivityMetric>("runs");
	return (
		<AtmosphereWindow
			title={t("Activity")}
			titleAside={t("6 months")}
			bodyClassName={styles.body}
			actions={
				<ToggleGroup<ActivityMetric>
					aria-label={t("What the calendar shows")}
					size="sm"
					value={[metric]}
					onValueChange={([next]) => next && setMetric(next)}
				>
					<ToggleGroupItem value="runs">{t("Runs")}</ToggleGroupItem>
					<ToggleGroupItem value="tokens">{t("Tokens")}</ToggleGroupItem>
				</ToggleGroup>
			}
		>
			{data === null ? (
				<Skeleton className={styles.calendarSkeleton} />
			) : data === "failed" ? (
				<Failed retry={retry} />
			) : (
				<Days days={data} metric={metric} day={day} onPick={onPick} />
			)}
		</AtmosphereWindow>
	);
}

const steps: Record<string, number> = {ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1};

function Days({
	days,
	metric,
	day,
	onPick,
}: {
	days: RunDay[];
	metric: ActivityMetric;
	day: string | null;
	onPick: (day: string) => void;
}) {
	const last = days.length - 1;
	// One stop for Tab, arrows move between the days.
	const [focused, setFocused] = useState(last);
	const grid = useRef<HTMLDivElement>(null);
	// On a narrow screen the calendar scrolls, and the latest weeks matter most.
	const scroller = useCallback((node: HTMLDivElement | null) => {
		if (node) node.scrollLeft = node.scrollWidth;
	}, []);

	const value = (item: RunDay) => item[metric];
	const text = metric === "runs" ? runsText : tokensText;
	const busiest = days.reduce((best, item) => (value(item) > value(best) ? item : best));
	const max = value(busiest);
	const about = (item: RunDay) =>
		item.runs ? `${runsText(item.runs)}, ${tokensText(item.tokens)}` : t("no runs");

	const onKeyDown = (event: KeyboardEvent) => {
		const step = steps[event.key];
		if (!step) return;
		event.preventDefault();
		const next = focused + step;
		if (next < 0 || next > last) return;
		setFocused(next);
		grid.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
	};

	// A month is named over the first week that begins in it.
	const months = days.flatMap((item, index) => {
		const month = item.day.slice(0, 7);
		const named = index % 7 === 0 && index > 0 && days[index - 7].day.slice(0, 7) !== month;
		return named ? [{month, column: index / 7 + 1}] : [];
	});

	return (
		<div className={styles.activity}>
			<div className={styles.chart}>
				<div className={styles.weekdays} aria-hidden="true">
					<span>{t("Mon")}</span>
					<span>{t("Wed")}</span>
					<span>{t("Fri")}</span>
				</div>
				<div ref={scroller} className={styles.scroller}>
					<div className={styles.months} aria-hidden="true">
						{months.map(({month, column}) => (
							<span key={month} style={{gridColumn: `${column} / span 3`}}>
								{monthName().format(dateOf(`${month}-01`))}
							</span>
						))}
					</div>
					<div
						ref={grid}
						role="group"
						aria-label={t("Days")}
						className={styles.days}
						onKeyDown={onKeyDown}
					>
						<Tooltip<RunDay>>
							{({payload}) => (
								<>
									{days.map((item, index) => (
										<TooltipTrigger
											key={item.day}
											payload={item}
											delay={0}
											closeOnClick={false}
											data-index={index}
											data-level={level(value(item), max)}
											className={styles.day}
											tabIndex={index === focused ? 0 : -1}
											aria-pressed={item.day === day}
											aria-label={`${formatDay(item.day)}: ${about(item)}`}
											onFocus={() => setFocused(index)}
											onClick={() => onPick(item.day)}
										/>
									))}
									<TooltipContent>
										{payload ? (
											<>
												{formatDay(payload.day)},{" "}
												{weekday().format(dateOf(payload.day))}
												<br />
												{about(payload)}
											</>
										) : null}
									</TooltipContent>
								</>
							)}
						</Tooltip>
					</div>
				</div>
			</div>
			<div className={styles.side}>
				<dl className={styles.summary}>
					<div>
						<dt>{t("Total")}</dt>
						<dd>{text(days.reduce((sum, item) => sum + value(item), 0))}</dd>
					</div>
					<div>
						<dt>{t("Days with runs")}</dt>
						<dd>{days.filter(item => item.runs).length}</dd>
					</div>
					<div>
						<dt>{t("Busiest day")}</dt>
						<dd>{max ? `${formatDay(busiest.day)}, ${text(max)}` : "—"}</dd>
					</div>
				</dl>
				<p className={styles.scale}>
					{t("Less")}
					{[0, 1, 2, 3, 4].map(step => (
						<span
							key={step}
							className={styles.swatch}
							data-level={step}
							aria-hidden="true"
						/>
					))}
					{t("More")}
				</p>
			</div>
		</div>
	);
}

function Timeline({
	day,
	now,
	onPick,
}: {
	day: string | null;
	now: Date;
	onPick: (day: string | null) => void;
}) {
	const {slug} = useWorkspace();
	const load = useCallback(() => {
		const {from, to} = spanOf(day, now);
		return api.runsBetween(slug, from.toISOString(), to.toISOString()).then(({runs}) => runs);
	}, [slug, day, now]);
	const {data, retry} = useLoaded(load);
	const current = today(now);

	return (
		<AtmosphereWindow
			title={t("Run timeline")}
			titleAside={day ? formatDay(day) : t("24 hours")}
			bodyClassName={styles.body}
		>
			<div className={styles.pager}>
				<Button
					variant="outline"
					size="icon-sm"
					aria-label={t("Previous day")}
					onClick={() => onPick(shiftDay(day ?? current, -1))}
				>
					<ChevronLeftIcon aria-hidden="true" strokeWidth={1.5} />
				</Button>
				<Button
					variant="outline"
					size="icon-sm"
					aria-label={t("Next day")}
					disabled={!day || day >= current}
					onClick={() => day && onPick(shiftDay(day, 1))}
				>
					<ChevronRightIcon aria-hidden="true" strokeWidth={1.5} />
				</Button>
				<Button variant="outline" size="sm" disabled={!day} onClick={() => onPick(null)}>
					{t("Last 24 hours")}
				</Button>
			</div>
			{data === null ? (
				<Skeleton className={styles.timelineSkeleton} />
			) : data === "failed" ? (
				<Failed retry={retry} />
			) : data.length === 0 ? (
				<p className={app.muted}>
					{day
						? t("No finished runs on {day}.", {day: formatDay(day)})
						: t("No finished runs in the last 24 hours.")}
				</p>
			) : (
				<Runs runs={data} day={day} now={now} />
			)}
		</AtmosphereWindow>
	);
}

function Runs({runs, day, now}: {runs: EndedRun[]; day: string | null; now: Date}) {
	const span = spanOf(day, now);
	const ticks = hourTicks(span);
	const failed = runs.filter(run => !run.ok).length;
	const spent = runs.reduce((sum, run) => sum + lasted(run), 0);
	const tokens = runs.reduce((sum, run) => sum + run.tokens, 0);
	const lines = ticks.map(tick => <i key={tick.at} style={{left: `${tick.at}%`}} />);
	const rows = agentRows(runs, span);
	const grouped = rows.some(row => row.bars.some(bar => bar.runs.length > 1));

	return (
		<>
			<p className={app.muted}>
				{failed ? t("{n} run, {failed} failed. Tokens: {tokens}. Total run time: {duration}.|{n} runs, {failed} failed. Tokens: {tokens}. Total run time: {duration}.", {n: runs.length, failed, tokens: formatTokens(tokens), duration: formatDuration(spent)}) : t("{n} run. Tokens: {tokens}. Total run time: {duration}.|{n} runs. Tokens: {tokens}. Total run time: {duration}.", {n: runs.length, tokens: formatTokens(tokens), duration: formatDuration(spent)})}
			</p>
			<div className={styles.timeline}>
				<div className={`${styles.rows} ${styles.runs}`}>
					<Tooltip<EndedRun>>
						{({payload}) => (
							<>
								{rows.map(row => (
									<div
										key={row.id}
										className={styles.row}
										role="group"
										aria-label={row.name}
									>
										<span className={styles.agent}>
											<UserAvatar
												user={{id: row.id, name: row.name, kind: "app"}}
												size="sm"
											/>
											{row.name}
										</span>
										<div
											className={styles.track}
											style={{"--lanes": row.lanes} as CSSProperties}
										>
											<div className={styles.lines} aria-hidden="true">
												{lines}
											</div>
											{row.bars.map(bar => {
												const Mark = bar.runs.length > 1 ? RunGroup : RunBar;
												const [first] = bar.runs;
												return (
													<Mark
														key={`${first.issue} ${first.startedAt}`}
														bar={bar}
													/>
												);
											})}
										</div>
									</div>
								))}
								<TooltipContent>
									{payload ? (
										<>
											{what(payload)}
											<br />
											{about(payload)}
										</>
									) : null}
								</TooltipContent>
							</>
						)}
					</Tooltip>
					<div className={styles.row} aria-hidden="true">
						<span />
						<div className={styles.axis}>
							{ticks.map(tick => (
								<span key={tick.at} style={{left: `${tick.at}%`}}>
									{tick.label}
								</span>
							))}
						</div>
					</div>
				</div>
			</div>
			<p className={`${styles.legend} ${styles.keys}`}>
				<span>
					<span className={styles.sample} aria-hidden="true" />{" "}{t("Succeeded")}
				</span>
				<span>
					<span className={styles.sample} data-failed="" aria-hidden="true" />{" "}{t("Failed")}
				</span>
				{grouped ? (
					<span>
						<span className={styles.sample} data-count="" aria-hidden="true">
							5
						</span>{" "}
						{t("Several short runs")}
					</span>
				) : null}
			</p>
			<Collapsible>
				<CollapsibleTrigger className={styles.more}>
					<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
					{t("Runs as a table")}
				</CollapsibleTrigger>
				<CollapsibleContent>
					<RunList runs={runs} />
				</CollapsibleContent>
			</Collapsible>
		</>
	);
}

const hours = (run: EndedRun) =>
	`${clock().format(new Date(run.startedAt))}–${clock().format(new Date(run.endedAt))}`;
const about = (run: EndedRun) =>
	[
		runKindNames[run.kind] ?? run.kind,
		`${hours(run)} (${formatDuration(lasted(run))})`,
		tokensText(run.tokens),
		run.ok ? null : t("failed"),
	]
		.filter(Boolean)
		.join(", ");

const placeOf = ({lane, left, width}: Bar) =>
	({left: `${left}%`, width: `${width}%`, "--lane": lane}) as CSSProperties;

function RunBar({bar}: {bar: Bar}) {
	const [run] = bar.runs;
	const {slug} = useWorkspace();
	const href = runHref(slug, run);
	const name = `${what(run)}. ${about(run)}`;
	return (
		<TooltipTrigger
			payload={run}
			delay={0}
			className={styles.bar}
			data-failed={run.ok ? undefined : ""}
			style={placeOf(bar)}
			render={
				href ? <Link href={href} aria-label={name} /> : <span role="img" aria-label={name} />
			}
		/>
	);
}

/** Short runs under one number: it opens the list of them. */
function RunGroup({bar}: {bar: Bar}) {
	const {slug} = useWorkspace();
	const {runs} = bar;
	const failed = !runs[0].ok;
	const title = `${runsText(runs.length)}${failed ? t(" with errors") : ""}`;
	return (
		<Popover>
			<PopoverTrigger
				openOnHover
				delay={0}
				closeDelay={150}
				className={styles.bar}
				data-count=""
				data-failed={failed ? "" : undefined}
				aria-label={t("{title}, from {clock}", {title, clock: clock().format(new Date(runs[0].startedAt))})}
				style={placeOf(bar)}
			>
				{runs.length}
			</PopoverTrigger>
			<PopoverContent className={styles.group}>
				<PopoverTitle>{title}</PopoverTitle>
				<ul>
					{runs.map(run => {
						const href = runHref(slug, run);
						return (
							<li key={`${run.issue} ${run.startedAt}`}>
								{href ? <Link href={href}>{what(run)}</Link> : what(run)}
								<span className={styles.project}>
									{hours(run)} ({formatDuration(lasted(run))}), {tokensText(run.tokens)}
								</span>
							</li>
						);
					})}
				</ul>
			</PopoverContent>
		</Popover>
	);
}

function RunList({runs}: {runs: EndedRun[]}) {
	const {slug} = useWorkspace();
	return (
		<Table aria-label={t("Runs by start time")} className={styles.list}>
			<TableHeader>
				<TableRow>
					<TableHead>{t("Time##of day")}</TableHead>
					<TableHead>{t("Agent")}</TableHead>
					<TableHead>{t("Issue")}</TableHead>
					<TableHead>{t("Kind of work")}</TableHead>
					<TableHead numeric>{t("Duration")}</TableHead>
					<TableHead numeric>{t("Tokens")}</TableHead>
					<TableHead>{t("Result")}</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{runs.map(run => {
					const href = runHref(slug, run);
					return (
						<TableRow key={`${run.agentId} ${run.issue} ${run.startedAt}`}>
							<TableCell>{hours(run)}</TableCell>
							<TableCell>{run.agent}</TableCell>
							<TableCell className={styles.issue}>
								{href ? <Link href={href}>{what(run)}</Link> : what(run)}
								{run.project ? (
									<span className={styles.project}>{run.project}</span>
								) : null}
							</TableCell>
							<TableCell>{runKindNames[run.kind] ?? run.kind}</TableCell>
							<TableCell numeric>{formatDuration(lasted(run))}</TableCell>
							<TableCell numeric>{formatTokens(run.tokens)}</TableCell>
							<TableCell>{run.ok ? t("Succeeded") : t("Failed")}</TableCell>
						</TableRow>
					);
				})}
			</TableBody>
		</Table>
	);
}
