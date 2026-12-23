import type {EvaluationReport} from "@/lib/api";
import {reportNames, reviewPassed, scoreSummary, scoreText, scoreTone} from "@/lib/issues";
import styles from "./evaluation-report.module.css";

export function ReportCards({report}: {report: EvaluationReport}) {
	const {scores} = report;
	const summary = scoreSummary(scores.map(item => item.score));
	const {average, lowest} = summary;
	const first = scores.find(item => item.score === lowest);
	// A model has a bar only when its project accepts models by the scores.
	const bar = report.kind === "review" ? (report.threshold ?? null) : (report.threshold ?? undefined);
	const minimum = report.rule === "minimum";
	const passed = bar ? reviewPassed(scores.map(item => item.score), bar, report.rule ?? "average") : summary.passed;
	const [title, text] =
		bar === undefined
			? [
					passed ? "Good result" : "Needs work",
					passed
						? "Every criterion scored above 8."
						: `Check “${first?.name}” first. For a good result every score must be above 8.`,
				]
			: bar === null
				? ["Report", "The evaluation step has no threshold, so the work moved on."]
				: [
						passed ? "Good result" : "Needs work",
						passed
							? `${minimum ? "Every score" : "The average score"} meets the threshold of ${scoreText(bar)}.`
							: `${minimum ? "At least one score" : "The average score"} is below the threshold of ${scoreText(bar)}. Check “${first?.name}” first.`,
					];
	return (
		<section className={styles.report} aria-label={reportNames[report.kind]}>
			<div className={styles.summary}>
				<div className={styles.average}>
					Average score
					<span><strong>{average}</strong> / 10</span>
				</div>
				<div>
					<h3>{title}</h3>
					<p>{text}</p>
				</div>
			</div>
			<ul className={styles.criteria}>
				{scores.map(({name, reason, score}) => (
					<li className={styles.card} key={name} data-tone={scoreTone(score)}>
						<div className={styles.heading}>
							<strong>{name}</strong>
							<span className={styles.score}><b>{score}</b> / 10</span>
						</div>
						<span className={styles.scale} aria-hidden="true">
							{Array.from({length: 10}, (_, i) => <span key={i} data-filled={i < score || undefined} />)}
						</span>
						<p>{reason}</p>
					</li>
				))}
			</ul>
			{report.note ? <p>{report.note}</p> : null}
		</section>
	);
}
