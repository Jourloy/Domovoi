import {useId} from "react";
import {ChevronDownIcon, ExternalLinkIcon} from "lucide-react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {profiles, type AnalysisBrief, type AnalysisReport} from "@/lib/analyses";
import {closenessName, excerpt, matchAxes, rankCompetitors} from "@/lib/analysis-report";
import {t} from "@/lib/language";
import app from "./app.module.css";
import styles from "./analysis-competitors.module.css";

export function Competitors({
	items,
	type,
	study,
}: {
	items: AnalysisReport["market"]["competitors"];
	type: AnalysisBrief["type"];
	/** A market report compares offers with each other: there is no idea to be close to. */
	study: boolean;
}) {
	const id = useId();
	const ranked = rankCompetitors(items);
	const rated = ranked.filter(({close}) => close !== null);
	const near = rated.filter(({close}) => (close ?? 0) >= 0.7).length;
	const axes = ranked.find(({item}) => item.match)?.item.match;
	return (
		<section aria-labelledby={id} className={styles.competitors} data-rated={!!axes}>
			<h2 id={id} className={app.h3}>
				<AtmosphereIcon name="analytics" size={32} />
				{study ? t("Who is already on the market") : axes ? t("How close the competitors are") : t("Competitors")}
			</h2>
			{!items.length && <p>{t("No confirmed competitors to compare with.")}</p>}
			{rated.length > 0 && (
				<p className={app.muted}>
					{t("Close to your idea: {near} of {length}. The most similar come first.", {near, length: items.length})}
				</p>
			)}
			{axes && (
				<div className={styles.head} aria-hidden="true">
					<span>{t("Competitor")}</span>
					{matchAxes(axes, type).map(({label}) => (
						<span key={label}>{label}</span>
					))}
					<span>{t("How your idea differs")}</span>
				</div>
			)}
			{ranked.map(({item, close}, i) => {
				const {name, price, overlap, weakness, signal, url, match} = item;
				return (
					<details key={i} className={styles.row}>
						<summary>
							<span className={styles.name}>
								<strong>{name}</strong>
								{close !== null && <b data-near={close >= 0.7}>{closenessName(close)}</b>}
								<span>{excerpt(price)}</span>
							</span>
							{match &&
								matchAxes(match, type).map(({label, level, text}) => (
									<span key={label} className={styles.level} data-level={level ?? "none"}>
										<i aria-hidden="true" />
										<span>
											<span className={styles.axis}>{label}: </span>
											{text}
										</span>
									</span>
								))}
							<span className={styles.difference}>
								{match && <span className={styles.axis}>{t("How your idea differs:")} </span>}
								{match ? match.difference : excerpt(overlap)}
							</span>
							<ChevronDownIcon size={18} aria-hidden="true" />
						</summary>
						<div className={styles.more}>
							<div>
								<strong>{study ? t("Segment and offer") : t("What you share")}</strong>
								<p>{match ? match.same : excerpt(overlap, 2)}</p>
							</div>
							<div>
								<strong>{t("Weak spot")}</strong>
								<p>{excerpt(weakness, 2)}</p>
							</div>
							<div>
								<strong>{profiles[type].signal}</strong>
								<p>{excerpt(signal, 2)}</p>
							</div>
							<a href={url} target="_blank" rel="noopener noreferrer nofollow">
								{t("Open source")}{" "}<ExternalLinkIcon size={13} aria-hidden="true" />
								<span className={app.srOnly}> — {name}</span>
							</a>
						</div>
					</details>
				);
			})}
		</section>
	);
}
