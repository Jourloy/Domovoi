import {ExternalLinkIcon} from "lucide-react";
import type {IssueRun} from "@/lib/api";
import {count, formatDateTime} from "@/lib/format";
import {changedFiles, formatDuration, formatTokens} from "@/lib/runs";
import styles from "./run-outcome.module.css";

const number = new Intl.NumberFormat("en-US");

function Lines({added, deleted}: {added: number | null; deleted: number | null}) {
	if (added === null && deleted === null) return <span className={styles.lines}>not text</span>;
	return (
		<span className={styles.lines}>
			<span className={styles.added} aria-label={count(added ?? 0, ["line added", "lines added"])}>
				+{number.format(added ?? 0)}
			</span>{" "}
			<span className={styles.deleted} aria-label={count(deleted ?? 0, ["line deleted", "lines deleted"])}>
				−{number.format(deleted ?? 0)}
			</span>
		</span>
	);
}

/** What a run of an agent took and left: its time and tokens, and, opened, its commits and the files they changed. */
export function RunOutcome({run}: {run: IssueRun}) {
	const commits = run.commits ?? [];
	const {files, hidden, added, deleted} = changedFiles(commits);
	const repos = new Set(commits.map(commit => commit.repo)).size > 1;
	const facts = (
		<>
			<span className={run.ok ? undefined : styles.failed}>{run.ok ? "Run" : "Run not finished"}</span>
			<span title={`${formatDateTime(run.startedAt)} — ${formatDateTime(run.endedAt)}`}>
				{formatDuration(new Date(run.endedAt).getTime() - new Date(run.startedAt).getTime())}
			</span>
			{run.tokens ? <span title={count(run.tokens, ["token", "tokens"])}>{formatTokens(run.tokens)} tokens</span> : null}
		</>
	);
	if (!commits.length) {
		return (
			<p className={styles.facts}>
				{facts}
				{run.commits ? <span>no commits</span> : null}
			</p>
		);
	}
	return (
		<details className={styles.outcome}>
			<summary>
				<span className={styles.facts}>
					{facts}
					<span>{count(commits.length, ["commit", "commits"])}</span>
					<span>{count(files.length + hidden, ["file", "files"])}</span>
					<Lines added={added} deleted={deleted} />
				</span>
			</summary>
			<div className={styles.details}>
				<h3>Commits</h3>
				<ul>
					{commits.map(commit => (
						<li key={commit.sha}>
							<code title={commit.sha}>{commit.sha.slice(0, 8)}</code>
							<span className={styles.name}>
								{commit.url ? (
									<a href={commit.url} target="_blank" rel="noreferrer">
										{commit.subject || "Untitled"}
										<ExternalLinkIcon aria-label="(opens on GitHub)" strokeWidth={1.5} />
									</a>
								) : (
									commit.subject || "Untitled"
								)}
								{repos ? <span className={styles.repo}> · {commit.repo}</span> : null}
							</span>
							<Lines added={commit.added} deleted={commit.deleted} />
						</li>
					))}
				</ul>
				<h3>Changed files</h3>
				<ul>
					{files.map(file => (
						<li key={`${file.repo}/${file.path}`}>
							<code className={styles.name}>{repos ? `${file.repo}/${file.path}` : file.path}</code>
							<Lines added={file.added} deleted={file.deleted} />
						</li>
					))}
				</ul>
				{hidden ? <p>The list is cut short: {count(hidden, ["more file is", "more files are"])} not shown.</p> : null}
			</div>
		</details>
	);
}
