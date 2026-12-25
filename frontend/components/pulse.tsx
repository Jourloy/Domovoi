"use client";

import {ChevronDownIcon} from "lucide-react";
import {useEffect, useMemo, useState, type CSSProperties, type PointerEvent} from "react";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@jourloy/00/ui/table";
import {Tooltip, TooltipContent, TooltipTrigger} from "@jourloy/00/ui/tooltip";
import {Link} from "@/components/navigation";
import {api, type PulsePoint} from "@/lib/api";
import {perLanguage, t} from "@/lib/language";
import {programName} from "@/lib/live";
import {
	programRows,
	pulseHours,
	pulseMetrics,
	pulsePaths,
	pulseSteps,
	type ProgramBar,
	type PulseHour,
	type PulseMetric,
} from "@/lib/pulse";
import {hourTicks, spanOf} from "@/lib/run-activity";
import {formatDuration} from "@/lib/runs";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import runs from "./run-activity.module.css";
import styles from "./pulse.module.css";

/** The app sends the points by five minutes. */
const REFRESH_MS = 5 * 60_000;
const clock = perLanguage(locale => new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hourCycle: "h23"}));
const percent = (value: number) => `${Math.round(value)}%`;

/** The load of the computer over the last day and the heavy programs agents had open. */
export function Pulse({computer}: {computer: string}) {
	const {slug} = useWorkspace();
	const [state, setState] = useState<{points: PulsePoint[]; now: Date} | "failed" | null>(null);
	useEffect(() => {
		let current = true;
		const load = () =>
			api.pulse(slug, computer).then(
				({points}) => current && setState({points, now: new Date()}),
				// A failed refresh keeps what is shown.
				() => current && setState(shown => shown ?? "failed")
			);
		void load();
		const timer = setInterval(load, REFRESH_MS);
		return () => {
			current = false;
			clearInterval(timer);
		};
	}, [slug, computer]);

	return (
		<AtmosphereWindow title={t("Load over a day")} bodyClassName={runs.body}>
			{state === null ? (
				<Skeleton className={styles.skeleton} />
			) : state === "failed" ? (
				<p className={app.muted}>{t("Could not load the data. Refresh the page to try again.")}</p>
			) : state.points.length ? (
				<Day points={state.points} now={state.now} />
			) : (
				<p className={app.muted}>
					{t("No records for the last day. The chart will appear a few minutes after the new version of the Domovoi app starts on the computer.")}
				</p>
			)}
		</AtmosphereWindow>
	);
}

function Day({points, now}: {points: PulsePoint[]; now: Date}) {
	const [picked, setPicked] = useState<number | null>(null);
	const span = useMemo(() => spanOf(null, now), [now]);
	const steps = useMemo(() => pulseSteps(points, span), [points, span]);
	const programs = useMemo(() => programRows(points, span), [points, span]);
	const shown = pulseMetrics.filter(({id}) => points.some(point => point[id] !== null));
	const ticks = hourTicks(span);
	const step = picked === null ? null : steps[picked];
	const lines = (
		<div className={runs.lines} aria-hidden="true">
			{ticks.map(tick => (
				<i key={tick.at} style={{left: `${tick.at}%`}} />
			))}
			{picked === null ? null : (
				<i className={styles.cursor} style={{left: `${((picked + 0.5) / steps.length) * 100}%`}} />
			)}
		</div>
	);
	const onMove = (event: PointerEvent<HTMLElement>) => {
		const {left, width} = event.currentTarget.getBoundingClientRect();
		const index = Math.floor(((event.clientX - left) / width) * steps.length);
		setPicked(Math.min(Math.max(index, 0), steps.length - 1));
	};
	const average = (metric: PulseMetric) => {
		const known = points.flatMap(point => point[metric] ?? []);
		return known.reduce((sum, value) => sum + value, 0) / known.length;
	};
	const reading = step
		? `${clock().format(step.from)}. ${
				shown.some(({id}) => step[id] !== null)
					? shown.map(({id, name}) => `${name} ${percent(step[id] ?? 0)}`).join(", ")
					: t("The app was not running")
			}`
		: t("Average over the day. {shown}", {shown: shown.map(({id, name}) => `${name} ${percent(average(id))}`).join(", ")});

	return (
		<>
			<p className={styles.reading}>{reading}</p>
			<div className={runs.timeline}>
				<div className={`${runs.rows} ${styles.rows}`}>
					{shown.map(({id, name}) => {
						const {line, area} = pulsePaths(steps, id);
						return (
							<div key={id} className={runs.row}>
								<span className={styles.metric}>{name}</span>
								<div
									className={styles.plot}
									role="img"
									aria-label={t("{name}: {percent} on average over the day", {name, percent: percent(average(id))})}
									onPointerMove={onMove}
									onPointerLeave={() => setPicked(null)}
								>
									{lines}
									<svg viewBox={`0 0 ${steps.length} 100`} preserveAspectRatio="none" aria-hidden="true">
										<path className={styles.area} d={area} />
										<path className={styles.line} d={line} />
									</svg>
								</div>
							</div>
						);
					})}
					<Tooltip<ProgramBar>>
						{({payload}) => (
							<>
								{programs.map(row => (
									<div
										key={row.program}
										className={runs.row}
										role="group"
										aria-label={programName(row.program)}
									>
										<span className={styles.metric}>{programName(row.program)}</span>
										<div className={runs.track} style={{"--lanes": row.lanes} as CSSProperties}>
											{lines}
											{row.bars.map(bar => (
												<ProgramTime key={`${bar.job} ${bar.from}`} bar={bar} />
											))}
										</div>
									</div>
								))}
								<TooltipContent>{payload ? aboutBar(payload) : null}</TooltipContent>
							</>
						)}
					</Tooltip>
					<div className={runs.row} aria-hidden="true">
						<span />
						<div className={runs.axis}>
							{ticks.map(tick => (
								<span key={tick.at} style={{left: `${tick.at}%`}}>
									{tick.label}
								</span>
							))}
						</div>
					</div>
				</div>
			</div>
			<p className={app.muted}>
				{programs.length ? t("Each strip runs from 0 to 100%. Below you can see when agents ran heavy programs.") : t("Each strip runs from 0 to 100%. Agents ran no heavy programs over the day.")}
			</p>
			<Collapsible>
				<CollapsibleTrigger className={runs.more}>
					<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
					{t("Load by hour")}
				</CollapsibleTrigger>
				<CollapsibleContent>
					<Hours hours={pulseHours(points)} metrics={shown} />
				</CollapsibleContent>
			</Collapsible>
		</>
	);
}

const aboutBar = (bar: ProgramBar) =>
	`${bar.job}, ${clock().format(bar.from)}–${clock().format(bar.to)} (${formatDuration(bar.to - bar.from)})`;

function ProgramTime({bar}: {bar: ProgramBar}) {
	const {slug} = useWorkspace();
	const name = aboutBar(bar);
	// DOM-12, or DOM-12#2 for a part; the id of an analysis is of no issue.
	const issue = /^[A-Z][A-Z0-9]*-\d+/.exec(bar.job)?.[0];
	return (
		<TooltipTrigger
			payload={bar}
			delay={0}
			className={runs.bar}
			style={{left: `${bar.left}%`, width: `${bar.width}%`, "--lane": bar.lane} as CSSProperties}
			render={
				issue ? <Link href={`/w/${slug}/issue/${issue}`} aria-label={name} /> : <span role="img" aria-label={name} />
			}
		/>
	);
}

function Hours({hours, metrics}: {hours: PulseHour[]; metrics: typeof pulseMetrics}) {
	return (
		<Table aria-label={t("Load by hour: average and peak")}>
			<TableHeader>
				<TableRow>
					<TableHead>{t("Hour")}</TableHead>
					{metrics.map(({id, name}) => (
						<TableHead key={id} numeric>
							{name}
						</TableHead>
					))}
					<TableHead>{t("Heavy programs")}</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{hours.map(hour => (
					<TableRow key={hour.from}>
						<TableCell>{clock().format(hour.from)}</TableCell>
						{metrics.map(({id}) => {
							const value = hour[id];
							return (
								<TableCell key={id} numeric>
									{value ? t("{percent}, up to {percent2}", {percent: percent(value.average), percent2: percent(value.peak)}) : "—"}
								</TableCell>
							);
						})}
						<TableCell>{hour.programs.map(programName).join(", ") || "—"}</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}
