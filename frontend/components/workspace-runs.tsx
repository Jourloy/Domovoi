"use client";

import {useCallback, useState} from "react";
import {api} from "@/lib/api";
import {t} from "@/lib/language";
import {periodStart, runKindNames, type Period} from "@/lib/runs";
import {UserAvatar} from "./icons";
import {IssueCharts} from "./issue-charts";
import {ModelComparison} from "./model-comparison";
import {PageHeader} from "./page-header";
import {RunActivity} from "./run-activity";
import {Failed, NoRuns, PeriodPicker, RunTable, RunTotals, RunsSkeleton, useLoaded} from "./run-stats";
import {TokenMap} from "./token-map";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";
import own from "./admin.module.css";
import activity from "./run-activity.module.css";

/** What agents of the workspace did in the tray app: owners only, as the API decides too. */
export function WorkspaceRunsPage() {
	const ws = useWorkspace();
	const [period, setPeriod] = useState<Period>("week");
	const load = useCallback(() => api.runStats(ws.slug, periodStart(period)).then(({stats}) => stats), [ws.slug, period]);
	const {data, retry} = useLoaded(load);

	if (!ws.isOwner) {
		return (
			<>
				<PageHeader title={t("Statistics")} />
				<p className={styles.muted}>{t("Only workspace owners can see agent statistics.")}</p>
			</>
		);
	}
	return (
		<>
			<PageHeader
				title={t("Statistics")}
				description={t("Agent runs in the desktop app: how many there were, how many tokens they used and how often they succeeded.")}
			/>
			<RunActivity />
			<div className={activity.totals}>
				<h2 className={styles.h3}>{t("Totals for the period")}</h2>
				<PeriodPicker value={period} onChange={setPeriod} />
			</div>
			{data === null ? (
				<RunsSkeleton />
			) : data === "failed" ? (
				<Failed retry={retry} />
			) : data.total.runs === 0 ? (
				<NoRuns>{t("Runs will appear here once an agent finishes an issue in the desktop app.")}</NoRuns>
			) : (
				<>
					<RunTotals total={data.total} />
					<TokenMap cells={data.map ?? []} />
					<IssueCharts period={period} />
					<ModelComparison stats={data} period={period} />
					<RunTable title={t("By project")} rows={data.projects} name={row => row.name ?? t("No project")} />
					<RunTable
						title={t("By agent")}
						rows={data.agents}
						name={row => (
							<span className={own.who}>
								<UserAvatar user={{id: row.id ?? "", name: row.name ?? "", kind: "app"}} size="sm" />
								{row.name}
							</span>
						)}
					/>
					<RunTable title={t("By kind of work")} rows={data.kinds} name={row => runKindNames[row.id ?? ""] ?? row.id} />
				</>
			)}
		</>
	);
}
