"use client";

import {RotateCcwIcon} from "lucide-react";
import {useCallback, useEffect, useState} from "react";
import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {AtmosphereWindow} from "@/components/cast/window";
import {Button} from "@/components/cast/button";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type StoppedIssue} from "@/lib/api";
import {ago, formatDateTime} from "@/lib/format";
import {t} from "@/lib/language";
import {jobHref, stopReason} from "@/lib/live";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {UserAvatar} from "./icons";
import {useWorkspace} from "./workspace";
import styles from "./now.module.css";

/** The agents that have stopped by themselves, on any computer: each is started again with a button, or all at once. */
export function StoppedAgents() {
	const ws = useWorkspace();
	const [issues, setIssues] = useState<StoppedIssue[]>([]);
	const [retrying, setRetrying] = useState<string[]>([]);
	const load = useCallback(async () => {
		// The page does without the list: it is read again after the next change.
		const loaded = await api.stopped(ws.slug).catch(() => null);
		if (loaded) setIssues(loaded.issues);
	}, [ws.slug]);
	useEffect(() => void load(), [load]);
	useIssuesChanged(load);

	const retry = async (ids: string[]) => {
		setRetrying(list => [...list, ...ids]);
		try {
			await api.retryStopped(ws.slug, ids);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not start the agents again.")), type: "error"});
		}
		await load();
		setRetrying(list => list.filter(id => !ids.includes(id)));
		announceIssuesChanged();
	};

	if (!issues.length) return null;
	const left = issues.filter(issue => !retrying.includes(issue.id)).map(issue => issue.id);
	return (
		<AtmosphereWindow
			title={t("Stopped agents")}
			titleAside={String(issues.length)}
			footer={<p>{t("Fix the cause first, then retry: each agent goes on from where it stopped.")}</p>}
			actions={
				issues.length > 1 ? (
					/* The bar of the window hides what the page paints under it, so its button needs a cast of its own. */
					<AtmosphereCast className={styles.stoppedCast}>
						<Button
							size="sm"
							data-a00-cast-mode="plain"
							disabled={!left.length}
							aria-busy={!left.length || undefined}
							onClick={() => void retry(left)}
						>
							<RotateCcwIcon aria-hidden="true" strokeWidth={1.5} />
							{left.length ? t("Retry all") : t("Retrying")}
						</Button>
					</AtmosphereCast>
				) : null
			}
		>
			{/* The list scrolls, so its buttons need a cast that is cut off with it. */}
			<AtmosphereCast className={styles.stoppedCast}>
			<ul className={`${styles.list} ${styles.stopped}`}>
				{issues.map(issue => {
					const agent = ws.member(issue.agentId);
					const project = ws.projects.find(item => item.id === issue.projectId);
					const busy = retrying.includes(issue.id);
					return (
						<li key={issue.id} className={styles.item}>
							<div className={styles.head}>
								<UserAvatar user={{id: issue.agentId, name: agent?.name ?? "", kind: "app"}} size="sm" />
								<div className={styles.what}>
									<Link href={jobHref(ws.slug, {id: issue.identifier, kind: "work"})} className={styles.title}>
										<span className={styles.number}>{issue.identifier}</span> {issue.title}
									</Link>
									<span className={styles.meta}>
										{[agent?.name, project?.name].filter(Boolean).join(" · ")} ·{" "}
										<time dateTime={issue.at} title={formatDateTime(issue.at)}>
											{ago(issue.at)}
										</time>
									</span>
									<span className={styles.reason}>{stopReason(issue.body)}</span>
								</div>
								<Button
									variant="outline"
									size="sm"
									className={styles.action}
									aria-label={t("Retry {identifier}", {identifier: issue.identifier})}
									disabled={busy}
									aria-busy={busy || undefined}
									onClick={() => void retry([issue.id])}
								>
									<RotateCcwIcon aria-hidden="true" strokeWidth={1.5} />
									{busy ? t("Retrying") : t("Retry")}
								</Button>
							</div>
						</li>
					);
				})}
			</ul>
			</AtmosphereCast>
		</AtmosphereWindow>
	);
}
