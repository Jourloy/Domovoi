import type {EvaluationReport} from "@/lib/api";
import {reportNames, reviewPassed, scoreSummary, scoreText, scoreTone} from "@/lib/issues";
import {t} from "@/lib/language";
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
					passed ? t("Good result") : t("Needs work"),
					passed
						? t("Every criterion scored above 8.")
						: t("Check “{name}” first. For a good result every score must be above 8.", {name: first && t(first.name)}),
				]
			: bar === null
				? [t("Report"), t("The evaluation step has no threshold, so the work moved on.")]
				: [
						passed ? t("Good result") : t("Needs work"),
						passed
							? minimum ? t("Every score meets the threshold of {scoreText}.", {scoreText: scoreText(bar)}) : t("The average score meets the threshold of {scoreText}.", {scoreText: scoreText(bar)})
							: minimum ? t("At least one score is below the threshold of {scoreText}. Check “{name}” first.", {scoreText: scoreText(bar), name: first && t(first.name)}) : t("The average score is below the threshold of {scoreText}. Check “{name}” first.", {scoreText: scoreText(bar), name: first && t(first.name)}),
					];
	return (
		<section className={styles.report} aria-label={reportNames[report.kind]}>
			<div className={styles.summary}>
				<div className={styles.average}>
					{t("Average score")}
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
							<strong>{t(name)}</strong>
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
