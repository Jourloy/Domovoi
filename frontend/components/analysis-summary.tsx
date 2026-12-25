import {useEffect, useId, useState, type ReactNode} from "react";
import {ArrowRightIcon, ChevronDownIcon, DownloadIcon} from "lucide-react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {Button} from "@jourloy/00/ui/button";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@jourloy/00/ui/tabs";
import {Link} from "@/components/navigation";
import {
	analysisSteps,
	markets,
	modes,
	marketSteps,
	preferencesByPopularity,
	steps,
	type AnalysisBrief,
	type AnalysisReport,
	type DecisionReport,
	type MarketReport,
} from "@/lib/analyses";
import {
	activityChart,
	decisions,
	excerpt,
	gamePeaks,
	registration,
	reportMarkdown,
	reportTitle,
	verdicts,
	type Chart,
	type ResultData,
} from "@/lib/analysis-report";
import {inside, locale, t} from "@/lib/language";
import {Competitors} from "./analysis-competitors";
import {Earnings} from "./analysis-economics";
import app from "./app.module.css";
import page from "./analyses.module.css";
import styles from "./analysis-summary.module.css";

function download(data: ResultData) {
	const blob = new Blob([reportMarkdown(data)], {type: "text/markdown;charset=utf-8"});
	const link = document.createElement("a");
	link.href = URL.createObjectURL(blob);
	link.download = `${reportTitle(data.brief).replace(/[\\/:*?"<>|]/g, "-")} — ${data.brief.mode ? inside(modes[data.brief.mode]) : t("analysis")}.md`;
	link.click();
	window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Gauge({title, verdict}: {title: string; verdict: keyof typeof verdicts}) {
	const level = {
		clear: 0,
		similar: 1,
		collision: 2,
		sparse: 0,
		moderate: 1,
		crowded: 2,
		unknown: null,
	}[verdict];
	return (
		<div className={styles.gauge} data-verdict={verdict}>
			<span>{title}</span>
			<svg viewBox="0 0 120 65" aria-hidden="true">
				{[0, 1, 2].map(i => (
					<path
						key={i}
						transform={`rotate(${i * 60} 60 60)`}
						d="M 10 60 A 50 50 0 0 1 35 16.7"
						fill="none"
						stroke={i === level ? "currentColor" : "var(--a00-border)"}
						strokeWidth="15"
						pathLength="10"
						strokeDasharray="9.5 1"
					/>
				))}
				{level === null ? null : (
					<g fill="var(--a00-ink)" transform={`rotate(${(level - 1) * 60} 60 60)`}>
						<path d="M 56 60 L 60 21 L 64 60 Z" />
						<circle cx="60" cy="60" r="5" />
					</g>
				)}
			</svg>
			<strong>{verdicts[verdict]}</strong>
		</div>
	);
}

function peaksChart(competitors: AnalysisReport["market"]["competitors"]) {
	const rows = gamePeaks(competitors);
	if (rows.length < 2) return null;
	return {
		title: t("Peak online players"),
		rows,
		note: t("Most players in the 30 days before the measurement · {length} of {length2} games", {length: rows.length, length2: competitors.length}),
	};
}

function marketChart({preferences}: MarketReport, brief: AnalysisBrief) {
	const ranked = preferencesByPopularity(preferences);
	if (!ranked.length) return null;
	return {
		percent: true,
		title: t("What {audience} value", {audience: markets[brief.type].audience}),
		note: t("Share of reviews that praise each quality. Reviews in total: {length}.", {length: preferences.reviews.length}),
		rows: ranked.map(({label, hits, share}) => ({
			name: label,
			value: share * 100,
			signal: `${hits[0].product} — ${excerpt(hits[0].detail)}`,
		})),
	};
}

function MarketChart({rows, title, note, percent}: Chart) {
	const id = useId();
	const max = percent ? 100 : Math.max(...rows.map(row => row.value));
	return (
		<section aria-labelledby={id}>
			<h2 id={id} className={app.h3}>
				<AtmosphereIcon name="analytics" size={32} />
				{title}
			</h2>
			{note && <p className={app.muted}>{note}</p>}
			{rows.map((row, i) => (
				<details key={i} className={styles.row}>
					<summary>
						{row.name}
						<strong>
							{percent ? `${Math.round(row.value)} %` : row.value.toLocaleString(locale())}
						</strong>
						<ChevronDownIcon size={16} aria-hidden="true" />
						<span className={styles.track} aria-hidden="true">
							<span style={{width: max ? `${(row.value / max) * 100}%` : 0}} />
						</span>
					</summary>
					<p>{row.signal}</p>
				</details>
			))}
		</section>
	);
}

export function CheckIdea({
	newAnalysis,
	index,
	title,
}: {
	newAnalysis: string;
	index: number;
	title: string;
}) {
	return (
		<Button
			variant="outline"
			className={page.checkIdea}
			nativeButton={false}
			render={<Link href={`${newAnalysis}&niche=${index}`} />}
		>
			{t("Test the idea")}
			<span className={app.srOnly}> — {title}</span>
			<ArrowRightIcon aria-hidden="true" />
		</Button>
	);
}

function Detail({index, title, children}: {index?: number; title: string; children: ReactNode}) {
	return (
		<details className={styles.direction}>
			<summary>
				<span>{index === undefined ? "?" : String(index + 1).padStart(2, "0")}</span>
				{title}
				<ChevronDownIcon size={18} aria-hidden="true" />
			</summary>
			{children}
		</details>
	);
}

function Demand({market}: {market: AnalysisReport["market"] | MarketReport["landscape"]}) {
	return (
		<section aria-labelledby="demand-title" className={styles.facts}>
			<h2 id="demand-title" className={app.h3}>
				<AtmosphereIcon name="review" size={32} />
				{t("Audience and demand")}
			</h2>
			<p>
				<b>{t("Who it is for.")}</b> {excerpt(market.audience)}
			</p>
			<p>
				<b>{t("What is known about demand.")}</b> {excerpt(market.demand, 2)}
			</p>
			<p>
				<b>{t("What the audience is missing.")}</b> {excerpt(market.gap, 2)}
			</p>
		</section>
	);
}

function Naming({naming}: {naming: AnalysisReport["naming"]}) {
	return (
		<section aria-labelledby="naming-title" className={styles.facts}>
			<h2 id="naming-title" className={app.h3}>
				<AtmosphereIcon name="review" size={32} />
				{t("Name##of a thing")}
			</h2>
			<p>{excerpt(naming.summary, 2)}</p>
			{naming.domains.length > 0 && (
				<ul className={styles.domains}>
					{naming.domains.map(({domain, status}) => (
						<li key={domain} data-status={status}>
							{domain} <b>{registration[status]}</b>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

function ResearchSummary({
	report,
	brief,
	newAnalysis,
}: {
	report: AnalysisReport | MarketReport;
	brief: AnalysisBrief;
	newAnalysis: string;
}) {
	const study = "landscape" in report;
	const strategy = study ? report.opportunities : report.strategy;
	const {highlights} = strategy;
	const market = study ? report.landscape : report.market;
	const coverage = study ? report.landscape.coverage : null;
	const chart = study
		? marketChart(report, brief)
		: brief.type === "game"
			? peaksChart(report.market.competitors)
			: null;
	const activity = study ? activityChart(report.landscape) : null;
	return (
		<article className={styles.summary}>
			<AtmosphereWindow title={t("Analysis result")} bodyClassName={styles.overview}>
				<div className={styles.lead}>
					<p>{highlights?.takeaway ?? excerpt(strategy.recommendation, 2)}</p>
					<div>
						<strong>{t("First step")}</strong>
						<p>{highlights?.nextStep ?? excerpt(strategy.firstStep)}</p>
					</div>
					<p className={app.muted}>
						<b>{t("Confidence in the conclusions.")}</b>{" "}
						{highlights?.confidence ?? excerpt(strategy.confidence)}
					</p>
				</div>
				<div className={styles.gauges}>
					{"naming" in report && <Gauge title={t("Name##of a thing")} verdict={report.naming.verdict} />}
					<Gauge title={t("Niche")} verdict={market.verdict} />
					{coverage && (
						<div className={styles.gauge}>
							<span>{t("Products examined")}</span>
							<b className={styles.examined}>
								{coverage.examined.toLocaleString(locale())}
							</b>
							<strong>
								{coverage.total === null
									? t("Market size unknown")
									: t("of {total}", {total: coverage.total.toLocaleString(locale())})}
							</strong>
						</div>
					)}
				</div>
			</AtmosphereWindow>
			<Earnings model={strategy.economics} />
			<Competitors items={market.competitors} type={brief.type} study={study} />
			<div className={styles.columns}>
				<div className={styles.charts}>
					{chart && <MarketChart {...chart} />}
					{activity && <MarketChart {...activity} />}
					<Demand market={market} />
					{"naming" in report && <Naming naming={report.naming} />}
				</div>
				<section aria-labelledby="directions-title">
					<h2 id="directions-title" className={app.h3}>
						<AtmosphereIcon name="layers" size={32} />
						{study ? marketSteps.opportunities : steps.strategy}
					</h2>
					{strategy.directions.map((item, i) => (
						<Detail key={i} index={i} title={item.title}>
							<p>{excerpt(item.change)}</p>
							{study && (
								<p>
									<b>{t("Why it is easier to start here.")}</b> {excerpt(item.reason)}
								</p>
							)}
							<p>
								<b>{t("Costs and risks.")}</b> {excerpt(item.risk, 2)}
							</p>
							<p>
								<b>{t("How to test.")}</b> {excerpt(item.test, 2)}
							</p>
							{study && (
								<CheckIdea newAnalysis={newAnalysis} index={i} title={item.title} />
							)}
						</Detail>
					))}
				</section>
			</div>
		</article>
	);
}

function DecisionSummary({report, change}: {report: DecisionReport; change: string}) {
	const {comparison, conclusion} = report;
	const {highlights} = conclusion;
	return (
		<article className={styles.summary}>
			<AtmosphereWindow title={t("Recommendation")} bodyClassName={styles.overview}>
				<div className={styles.lead}>
					<p>{decisions[conclusion.verdict]}</p>
					<div>
						<strong>{excerpt(change)}</strong>
						<p>{highlights?.takeaway ?? excerpt(conclusion.recommendation, 2)}</p>
					</div>
					<p className={app.muted}>
						<b>{t("Confidence in the conclusion.")}</b>{" "}
						{highlights?.confidence ?? excerpt(conclusion.confidence)}
					</p>
				</div>
				<div className={styles.criteria}>
					<div>
						<strong>{t("How to test")}</strong>
						<p>{highlights?.nextStep ?? excerpt(conclusion.experiment)}</p>
					</div>
					<div>
						<strong>{t("When to change")}</strong>
						<p>{excerpt(conclusion.adoptIf)}</p>
					</div>
					<div>
						<strong>{t("When to stop")}</strong>
						<p>{excerpt(conclusion.stopIf)}</p>
					</div>
				</div>
			</AtmosphereWindow>
			<div className={styles.columns}>
				<section aria-labelledby="options-title">
					<h2 id="options-title" className={app.h3}>
						<AtmosphereIcon name="layers" size={32} />
						{t("Comparison of options")}
					</h2>
					{[comparison.current, comparison.proposed].map((item, i) => (
						<Detail key={i} index={i} title={i === 0 ? decisions.keep : decisions.change}>
							<p>
								<b>{t("Pros.")}</b> {excerpt(item.benefit)}
							</p>
							<p>
								<b>{t("Cons.")}</b> {excerpt(item.drawback)}
							</p>
							<p>
								<b>{t("Costs and risks.")}</b> {excerpt(item.cost)}
							</p>
						</Detail>
					))}
					<Detail title={t("The case against the recommendation")}>
						<p>{excerpt(conclusion.counterargument, 2)}</p>
					</Detail>
				</section>
				<section aria-labelledby="impact-title">
					<h2 id="impact-title" className={app.h3}>
						<AtmosphereIcon name="review" size={32} />
						{t("Who the change affects")}
					</h2>
					{comparison.impact.map((item, i) => (
						<Detail key={i} index={i} title={item.audience}>
							<p>
								<b>{t("Now.")}</b> {excerpt(item.current)}
							</p>
							<p>
								<b>{t("After the change.")}</b> {excerpt(item.proposed)}
							</p>
						</Detail>
					))}
				</section>
			</div>
		</article>
	);
}

function sectionHash(mode: AnalysisBrief["mode"]) {
	if (typeof window === "undefined" || mode === "decision") return false;
	const id = window.location.hash.slice(1);
	return (
		Object.hasOwn(analysisSteps[mode ?? "idea"], id) || (mode === "market" && /^niche-\d+$/.test(id))
	);
}

export function ReportTabs({
	children,
	newAnalysis,
	...data
}: ResultData & {children: ReactNode; newAnalysis: string}) {
	const {brief, report} = data;
	const mode = brief.mode;
	const [tab, setTab] = useState(() => (sectionHash(mode) ? "full" : "summary"));
	useEffect(() => {
		function followLink() {
			if (sectionHash(mode)) setTab("full");
		}
		window.addEventListener("hashchange", followLink);
		return () => window.removeEventListener("hashchange", followLink);
	}, [mode]);
	return (
		<Tabs
			className={styles.tabs}
			value={tab}
			onValueChange={value => {
				if (value === "summary" && sectionHash(mode)) {
					history.replaceState(history.state, "", location.pathname + location.search);
				}
				setTab(String(value));
			}}
		>
			<div className={styles.toolbar}>
				<TabsList variant="line" aria-label={t("Report view")}>
					<TabsTrigger value="summary">{t("For people")}</TabsTrigger>
					<TabsTrigger value="full">{t("For AI")}</TabsTrigger>
				</TabsList>
				<Button variant="outline" onClick={() => download(data)}>
					<DownloadIcon aria-hidden="true" />
					{t("Download Markdown")}
				</Button>
			</div>
			<TabsContent value="summary">
				{"conclusion" in report ? (
					<DecisionSummary
						report={report}
						change={brief.mode === "decision" ? brief.change : ""}
					/>
				) : (
					<ResearchSummary report={report} brief={brief} newAnalysis={newAnalysis} />
				)}
			</TabsContent>
			<TabsContent value="full">{children}</TabsContent>
		</Tabs>
	);
}
