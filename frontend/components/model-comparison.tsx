"use client";

import {useCallback, useState} from "react";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/cast/table";
import {api, type RunStats} from "@/lib/api";
import {effortName} from "@/lib/automation";
import {count} from "@/lib/format";
import {scoreText} from "@/lib/issues";
import {t} from "@/lib/language";
import {
	formatDuration,
	formatTokens,
	perIssue,
	periodStart,
	runKindNames,
	successShare,
	type Period,
} from "@/lib/runs";
import {UserAvatar} from "./icons";
import {Failed, RunsSkeleton, useLoaded} from "./run-stats";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";
import own from "./admin.module.css";

/** Agents, their models and efforts at one kind of work, in the order of the API: the best scores first. */
export function ModelComparison({stats, period}: {stats: RunStats; period: Period}) {
	const ws = useWorkspace();
	const [picked, setPicked] = useState("work");
	const [pickedProject, setProject] = useState("");
	const [label, setLabel] = useState("");
	const projects = stats.projects.filter(({id}) => id);
	const project = projects.some(({id}) => id === pickedProject) ? pickedProject : "";
	const load = useCallback(
		() => api.runModels(ws.slug, {since: periodStart(period), project, label}).then(({models}) => models),
		[ws.slug, period, project, label]
	);
	const {data, retry} = useLoaded(load);
	const kinds = stats.kinds.map(({id}) => id ?? "");
	// Another period may have no runs of the picked kind, as of the picked project.
	const kind = kinds.includes(picked) ? picked : kinds[0];
	const rows = Array.isArray(data) ? data.filter(row => row.kind === kind) : [];
	return (
		<section className={`${own.runs} ${own.models}`} aria-labelledby="models">
			<div className={own.comparison}>
				<h2 id="models" className={styles.h3}>
					{t("Model comparison")}
				</h2>
				<div className={own.filters}>
					<NativeSelect aria-label={t("Type of work")} value={kind} onChange={event => setPicked(event.target.value)}>
						{kinds.map(id => (
							<NativeSelectOption key={id} value={id}>
								{runKindNames[id] ?? id}
							</NativeSelectOption>
						))}
					</NativeSelect>
					{projects.length ? (
						<NativeSelect aria-label={t("Project")} value={project} onChange={event => setProject(event.target.value)}>
							<NativeSelectOption value="">{t("All projects")}</NativeSelectOption>
							{projects.map(item => (
								<NativeSelectOption key={item.id} value={item.id ?? ""}>
									{item.name}
								</NativeSelectOption>
							))}
						</NativeSelect>
					) : null}
					{ws.labels.length ? (
						<NativeSelect aria-label={t("Label")} value={label} onChange={event => setLabel(event.target.value)}>
							<NativeSelectOption value="">{t("All labels")}</NativeSelectOption>
							{ws.labels.map(item => (
								<NativeSelectOption key={item.id} value={item.id}>
									{item.name}
								</NativeSelectOption>
							))}
						</NativeSelect>
					) : null}
				</div>
			</div>
			<p className={styles.muted}>
				{t("The score is the average rating of the result by the evaluator agent. Tokens and time add up every run of the issue, including rework.")}
			</p>
			{data === null ? (
				<RunsSkeleton />
			) : data === "failed" ? (
				<Failed retry={retry} />
			) : rows.length === 0 ? (
				<p className={styles.muted}>{t("No such runs in this period.")}</p>
			) : (
				<Table aria-labelledby="models" containerLabel={t("Model comparison")}>
					<TableHeader>
						<TableRow>
							<TableHead>{t("Agent and model")}</TableHead>
							<TableHead numeric>{t("Score")}</TableHead>
							<TableHead numeric>{t("Issues")}</TableHead>
							<TableHead numeric>{t("Tokens per issue")}</TableHead>
							<TableHead numeric>{t("Time per issue")}</TableHead>
							<TableHead numeric>{t("Succeeded")}</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{rows.map(row => {
							const {tokens, ms} = perIssue(row);
							return (
								<TableRow key={JSON.stringify([row.agentId, row.model, row.effort])}>
									<TableCell className={own.name}>
										<span className={own.who}>
											<UserAvatar user={{id: row.agentId, name: row.agent, kind: "app"}} size="sm" />
											<span className={own.model}>
												{row.agent}
												<span className={own.slug}>
													{row.model ?? t("Model not recorded")}
													{row.effort ? ` · ${effortName(row.effort)}` : null}
												</span>
											</span>
										</span>
									</TableCell>
									<TableCell numeric>
										{row.score === null ? "—" : scoreText(row.score)}
										{row.evaluations ? (
											<span className={own.slug}>{count(row.evaluations, ["evaluation", "evaluations"])}</span>
										) : null}
									</TableCell>
									<TableCell numeric>{row.issues}</TableCell>
									<TableCell numeric>{formatTokens(tokens)}</TableCell>
									<TableCell numeric>{formatDuration(ms)}</TableCell>
									<TableCell numeric>{successShare(row)}</TableCell>
								</TableRow>
							);
						})}
					</TableBody>
				</Table>
			)}
		</section>
	);
}
