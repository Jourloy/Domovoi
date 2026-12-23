"use client";

import {useEffect, useState, type ReactNode} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Empty, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/ui/empty";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@jourloy/00/ui/table";
import {ToggleGroup, ToggleGroupItem} from "@jourloy/00/ui/toggle-group";
import type {RunGroup} from "@/lib/api";
import {formatDuration, formatTokens, periods, successShare, type Period} from "@/lib/runs";
import styles from "./app.module.css";
import own from "./admin.module.css";

const number = new Intl.NumberFormat("en-US");

export function PeriodPicker({value, onChange}: {value: Period; onChange: (period: Period) => void}) {
	return (
		<ToggleGroup<Period>
			aria-label="Period"
			variant="outline"
			value={[value]}
			onValueChange={([period]) => period && onChange(period)}
		>
			{periods.map(item => (
				<ToggleGroupItem key={item.value} value={item.value}>
					{item.label}
				</ToggleGroupItem>
			))}
		</ToggleGroup>
	);
}

/** What `load` gives; it reloads when `load` changes, and an older answer never replaces a newer one. */
export function useLoaded<T>(load: () => Promise<T>) {
	const [state, setState] = useState<{load: () => Promise<T>; data: T | "failed"} | null>(null);
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		let current = true;
		load().then(
			data => current && setState({load, data}),
			() => current && setState({load, data: "failed"})
		);
		return () => {
			current = false;
		};
	}, [load, attempt]);
	// While the next one loads, the last answer stays out of sight: it is of another period or person.
	const data = state?.load === load ? state.data : null;
	return {data, retry: () => setAttempt(n => n + 1)};
}

export function Failed({retry}: {retry: () => void}) {
	return (
		<p className={styles.muted}>
			Could not load the statistics.{" "}
			<Button variant="link" size="sm" onClick={retry}>
				Try again
			</Button>
		</p>
	);
}

export function RunTotals({total}: {total: RunGroup}) {
	const metrics = [
		{label: "Runs", value: number.format(total.runs)},
		{label: "Tokens", value: formatTokens(total.tokens), note: number.format(total.tokens)},
		{label: "Succeeded", value: successShare(total), note: `${number.format(total.succeeded)} of ${number.format(total.runs)}`},
		{label: "Average", value: total.runs ? formatDuration(total.avgMs) : "—", note: "per run"},
	];
	return (
		<dl className={own.metrics}>
			{metrics.map(({label, value, note}) => (
				<div key={label} className={own.metric}>
					<dt>{label}</dt>
					<dd className={own.value}>{value}</dd>
					{note ? <dd className={own.note}>{note}</dd> : null}
				</div>
			))}
		</dl>
	);
}

/** One way to split the runs: by project, agent, kind of work or workspace. */
export function RunTable({title, rows, name}: {title: string; rows: RunGroup[]; name: (row: RunGroup) => ReactNode}) {
	if (rows.length === 0) return null;
	return (
		<section className={own.runs} aria-label={title}>
			<h2 className={styles.h3}>{title}</h2>
			<Table aria-label={title}>
				<TableHeader>
					<TableRow>
						<TableHead />
						<TableHead numeric>Runs</TableHead>
						<TableHead numeric>Tokens</TableHead>
						<TableHead numeric>Succeeded</TableHead>
						<TableHead numeric>Average</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map(row => (
						<TableRow key={row.id ?? ""}>
							<TableCell className={own.name}>{name(row)}</TableCell>
							<TableCell numeric>{number.format(row.runs)}</TableCell>
							<TableCell numeric title={number.format(row.tokens)}>
								{formatTokens(row.tokens)}
							</TableCell>
							<TableCell numeric>{successShare(row)}</TableCell>
							<TableCell numeric>{formatDuration(row.avgMs)}</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</section>
	);
}

export function NoRuns({children}: {children: ReactNode}) {
	return (
		<Empty>
			<EmptyHeader>
				<EmptyTitle>No runs in this period</EmptyTitle>
				<EmptyDescription>{children}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

export const RunsSkeleton = () => <Skeleton className={own.tableSkeleton} />;
