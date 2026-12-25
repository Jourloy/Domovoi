import {useEffect} from "react";
import {ExternalLinkIcon} from "lucide-react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import type {ProjectType} from "@/lib/api";
import {
	decisionSteps,
	markets,
	marketSteps,
	profiles,
	steps,
	type Analysis,
	type AnalysisReport,
	type DecisionReport,
	type Evidence,
	type MarketReport,
} from "@/lib/analyses";
import {formatDateTime} from "@/lib/format";
import {decisions, matchAxes, registration, verdicts} from "@/lib/analysis-report";
import {inside, locale, t} from "@/lib/language";
import {Earnings} from "./analysis-economics";
import {Preferences} from "./analysis-preferences";
import {ReportTabs, CheckIdea} from "./analysis-summary";
import app from "./app.module.css";
import styles from "./analyses.module.css";

function Source({url, children}: {url: string; children: string}) {
	return (
		<a href={url} target="_blank" rel="noopener noreferrer nofollow">
			{children} <ExternalLinkIcon size={13} aria-hidden="true" />
		</a>
	);
}

function Findings({items}: {items: Evidence[]}) {
	return (
		<div className={styles.findings}>
			{items.map(({title, detail, url}, index) => (
				<div key={index}>
					<strong>
						<Source url={url}>{title}</Source>
					</strong>
					<p>{detail}</p>
				</div>
			))}
		</div>
	);
}

function DecisionResult({report, change}: {report: DecisionReport; change: string}) {
	const {context, comparison, conclusion} = report;
	const options = {current: decisions.keep, proposed: decisions.change};
	return (
		<article className={styles.report}>
			<p className={styles.question}>{change}</p>
			<AtmosphereWindow title={t("Recommendation")} padded bodyClassName={app.stack}>
				<h2 className={app.h2}>
					<AtmosphereIcon name="review" size={32} />
					{decisions[conclusion.verdict]}
				</h2>
				<p className={styles.recommendation}>{conclusion.recommendation}</p>
				<p>
					<b>{t("The case against.")}</b> {conclusion.counterargument}
				</p>
				<p className={app.muted}>
					<b>{t("Confidence in the conclusion.")}</b> {conclusion.confidence}
				</p>
			</AtmosphereWindow>
			<section className={app.stack}>
				<h2 className={app.h2}>{decisionSteps.comparison}</h2>
				<p>
					<b>{t("How it is now.")}</b> {context.baseline}
				</p>
				<p>
					<b>{t("What matters.")}</b> {context.goal}
				</p>
				<div className={styles.options}>
					{(["current", "proposed"] as const).map(key => (
						<section key={key}>
							<h3 className={app.h3}>{options[key]}</h3>
							<div>
								<strong>{t("Pros")}</strong>
								<p>{comparison[key].benefit}</p>
							</div>
							<div>
								<strong>{t("Cons")}</strong>
								<p>{comparison[key].drawback}</p>
							</div>
							<div>
								<strong>{t("Costs and risks")}</strong>
								<p>{comparison[key].cost}</p>
							</div>
						</section>
					))}
				</div>
				{comparison.impact.map((row, index) => (
					<div key={index} className={app.stack}>
						<h3 className={app.h3}>{row.audience}</h3>
						<div className={styles.pair}>
							<div>
								<strong>{t("Now")}</strong>
								<p>{row.current}</p>
							</div>
							<div>
								<strong>{t("After the change")}</strong>
								<p>{row.proposed}</p>
							</div>
						</div>
					</div>
				))}
			</section>
			<section className={app.stack}>
				<h2 className={app.h2}>{t("How to test the decision")}</h2>
				<p>{conclusion.experiment}</p>
				<div className={styles.pair}>
					<div className={styles.callout}>
						<strong>{t("When to change")}</strong>
						<p>{conclusion.adoptIf}</p>
					</div>
					<div className={styles.verdict}>
						<strong>{t("When to stop")}</strong>
						<p>{conclusion.stopIf}</p>
					</div>
				</div>
			</section>
			<section className={app.stack}>
				<h2 className={app.h2}>{t("What the conclusion is based on")}</h2>
				{context.evidence.length ? (
					<Findings items={context.evidence} />
				) : (
					<p>{t("There are no confirmed examples from public sources.")}</p>
				)}
				<p className={app.muted}>
					<b>{t("Assumptions and limits.")}</b> {context.assumptions}
				</p>
			</section>
		</article>
	);
}

function Coverage({coverage}: {coverage: MarketReport["landscape"]["coverage"]}) {
	return (
		<div className={styles.verdict}>
			<span>{t("Research coverage")}</span>
			<strong>
				{coverage.total !== null ? t("Examined {examined} of {total}", {examined: coverage.examined.toLocaleString(locale()), total: coverage.total.toLocaleString(locale())}) : t("Examined {examined}", {examined: coverage.examined.toLocaleString(locale())})}
			</strong>
			<p>{coverage.scope}</p>
			{coverage.total === null ? (
				<p className={app.muted}>{t("The full market size is unknown.")}</p>
			) : null}
			{coverage.url ? <Source url={coverage.url}>{t("Sample source")}</Source> : null}
		</div>
	);
}

function Activity({activity}: {activity: MarketReport["landscape"]["competitors"][number]["activity"]}) {
	if (!activity) return <p className={app.muted}>{t("Activity data is unavailable.")}</p>;
	const {metric, period, value, url} = activity;
	return (
		<div className={styles.activity}>
			<span>{metric}</span>
			<div>
				<strong>{value.toLocaleString(locale())}</strong>
			</div>
			<Source url={url}>
				{/^\d{4}-\d\d-\d\dT/.test(period) && Number.isFinite(Date.parse(period))
					? formatDateTime(period)
					: period}
			</Source>
		</div>
	);
}

export function AnalysisResult({analysis, newAnalysis}: {analysis: Analysis; newAnalysis: string}) {
	const {sections, type, brief, attachments, finishedAt, createdAt} = analysis;
	if (!sections) return null;
	return (
		<ReportTabs
			brief={brief}
			report={sections}
			date={finishedAt ?? createdAt}
			attachments={attachments}
			newAnalysis={newAnalysis}
		>
			{"conclusion" in sections ? (
				<DecisionResult
					report={sections}
					change={brief.mode === "decision" ? brief.change : ""}
				/>
			) : (
				<FullReport report={sections} type={type} newAnalysis={newAnalysis} />
			)}
		</ReportTabs>
	);
}

function FullReport({
	report,
	type,
	newAnalysis,
}: {
	report: AnalysisReport | MarketReport;
	type: ProjectType;
	newAnalysis: string;
}) {
	const study = "landscape" in report;
	const naming = study ? null : report.naming;
	const market = study ? report.landscape : report.market;
	const strategy = study ? report.opportunities : report.strategy;
	const phases = study ? marketSteps : steps;
	// The target only exists once the report and its full tab have mounted.
	useEffect(() => {
		const hash = window.location.hash;
		if (Object.hasOwn(phases, hash.slice(1))) {
			document.getElementById(hash.slice(1))?.scrollIntoView();
		}
		if (study && hash.startsWith("#niche-")) {
			const card = document.getElementById(hash.slice(1));
			card?.focus({preventScroll: true});
			card?.scrollIntoView({block: "center"});
		}
	}, [study, phases]);
	return (
		<article className={styles.report}>
			<AtmosphereWindow title={t("Analysis result")} padded bodyClassName={app.stack}>
				<p className={styles.recommendation}>{strategy.recommendation}</p>
				<div className={styles.pair}>
					{naming ? (
						<div className={styles.verdict} data-tone={naming.verdict}>
							<span>{t("Name##of a thing")}</span>
							<strong>{verdicts[naming.verdict]}</strong>
							<p>{naming.summary}</p>
						</div>
					) : null}
					<div className={styles.verdict} data-tone={market.verdict}>
						<span>{t("Niche")}</span>
						<strong>{verdicts[market.verdict]}</strong>
						<p>{market.summary}</p>
					</div>
					{study ? <Coverage coverage={report.landscape.coverage} /> : null}
				</div>
				<p className={app.muted}>
					<b>{t("Confidence in the conclusions.")}</b> {strategy.confidence}
				</p>
			</AtmosphereWindow>
			<Earnings model={strategy.economics} full />
			<nav aria-label={t("Report sections")} className={styles.jump}>
				{Object.entries(phases).map(([key, label]) => (
					<a key={key} href={`#${key}`}>
						{label}
					</a>
				))}
			</nav>
			{naming ? (
				<section id="naming" className={app.stack}>
					<h2 className={app.h2}>
						<AtmosphereIcon name="review" size={32} /> {steps.naming}
					</h2>
					<p>{naming.scope}</p>
					{naming.domains.length ? (
						<>
							<div className={styles.domains}>
								{naming.domains.map(({domain, status, url, checkedAt}) => (
									<div key={domain} data-tone={status}>
										<Source url={url}>{domain}</Source>
										<strong>{registration[status]}</strong>
										<span className={app.muted}>{formatDateTime(checkedAt)}</span>
									</div>
								))}
							</div>
							<p className={app.muted}>
								{t("A domain missing from the registry is not guaranteed to be available. Check it with a registrar before you register it.")}
							</p>
						</>
					) : null}
					{naming.checks.length ? <Findings items={naming.checks} /> : null}
					<div className={styles.callout}>
						<strong>{t("What to do about the name")}</strong>
						<p>{naming.alternatives}</p>
					</div>
				</section>
			) : null}
			<section id={study ? "landscape" : "market"} className={app.stack}>
				<h2 className={app.h2}>
					<AtmosphereIcon name="analytics" size={32} />{" "}
					{study ? marketSteps.landscape : steps.market}
				</h2>
				<div className={styles.pair}>
					<div>
						<strong>{t("Who it is for")}</strong>
						<p>{market.audience}</p>
					</div>
					<div>
						<strong>{t("What is known about demand")}</strong>
						<p>{market.demand}</p>
					</div>
				</div>
				{market.signals.length ? <Findings items={market.signals} /> : null}
				<h3 className={app.h3}>{study ? t("Comparison of offers") : profiles[type].comparison}</h3>
				{market.competitors.length ? (
					<div className={styles.comparison}>
						{market.competitors.map((item, index) => {
							const {name, overlap, price, signal, weakness, url, match} = item;
							return (
								<div key={index}>
									<div>
										<strong>
											<Source url={url}>{name}</Source>
										</strong>
										<p className={app.muted}>{price}</p>
									</div>
									<div>
										<span>{study ? t("Segment and offer") : t("In common")}</span>
										<p>{overlap}</p>
										{match ? (
											<>
												<p className={app.muted}>
													{matchAxes(match, type)
														.map(axis => `${axis.label} — ${inside(axis.text)}`)
														.join(" · ")}
												</p>
												<p>
													<b>{t("How your idea differs.")}</b> {match.difference}
												</p>
											</>
										) : null}
									</div>
									<div>
										{study ? (
											<Activity
												activity={report.landscape.competitors[index]!.activity}
											/>
										) : (
											<span>{profiles[type].signal}</span>
										)}
										<p>{signal}</p>
									</div>
									<div>
										<span>{t("Limitations")}</span>
										<p>{weakness}</p>
									</div>
								</div>
							);
						})}
					</div>
				) : (
					<p>{t("There are no confirmed alternatives to compare.")}</p>
				)}
				<p className={app.muted}>
					<b>{t("Research limits.")}</b> {market.limits}
				</p>
				<div className={styles.callout}>
					<strong>{t("What the audience is missing")}</strong>
					<p>{market.gap}</p>
				</div>
			</section>
			{study ? (
				<section id="preferences" className={app.stack}>
					<h2 className={app.h2}>
						<AtmosphereIcon name="review" size={32} />
						{t("What {audience} value", {audience: markets[type].audience})}
					</h2>
					<Preferences data={report.preferences} />
					<h3 className={app.h3}>{t("Problems that remain")}</h3>
					{report.preferences.pains.length ? (
						<Findings items={report.preferences.pains} />
					) : (
						<p>{t("No recurring problems were confirmed in this sample.")}</p>
					)}
				</section>
			) : null}
			<section id={study ? "opportunities" : "strategy"} className={app.stack}>
				<h2 className={app.h2}>
					<AtmosphereIcon name="layers" size={32} />{" "}
					{study ? marketSteps.opportunities : steps.strategy}
				</h2>
				<div className={styles.options}>
					{strategy.directions.map(({title, change, reason, risk, test}, index) => (
						<section
							key={index}
							id={study ? `niche-${index}` : undefined}
							tabIndex={study ? -1 : undefined}
						>
							<h3 className={app.h3}>{title}</h3>
							<p>{change}</p>
							<div>
								<strong>{study ? t("Why it is easier to start here") : t("How to stand out")}</strong>
								<p>{reason}</p>
							</div>
							<div>
								<strong>{t("Costs and risks")}</strong>
								<p>{risk}</p>
							</div>
							<div>
								<strong>{t("How to test")}</strong>
								<p>{test}</p>
								{study ? (
									<CheckIdea newAnalysis={newAnalysis} index={index} title={title} />
								) : null}
							</div>
						</section>
					))}
				</div>
				<div className={styles.callout}>
					<strong>{t("First step")}</strong>
					<p>{strategy.firstStep}</p>
				</div>
			</section>
		</article>
	);
}
