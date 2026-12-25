import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import type {Economics} from "@/lib/analyses";
import {assumedNote, estimate, threshold} from "@/lib/analysis-report";
import {locale, rich, t} from "@/lib/language";
import app from "./app.module.css";
import styles from "./analysis-economics.module.css";

export function Earnings({model, full = false}: {model?: Economics; full?: boolean}) {
	const heading = (
		<h2 className={app.h3}>
			<AtmosphereIcon name="payment" size={32} />
			{t("Revenue and profit in the first 12 months")}
		</h2>
	);
	if (!model || "missing" in model)
		return (
			<section className={styles.earnings}>
				{heading}
				<p className={app.muted}>
					{model?.missing ??
						t("This report has no estimate. It needs a price, a sales volume, and costs.")}
				</p>
				<p>{t("To get rough figures, update the Domovoi app and run the analysis again.")}</p>
			</section>
		);
	const {scenarios, breakEven} = estimate(model);
	const money = new Intl.NumberFormat(locale(), {
		style: "currency",
		currency: model.currency,
		minimumFractionDigits: 0,
		maximumFractionDigits: 2,
	}).format;
	const note = assumedNote(model);
	const inputs = [
		{key: "price", label: t("Price"), value: model.price},
		{key: "unitCost", label: t("Cost per unit"), value: model.unitCost},
		{key: "fixedCosts", label: t("Fixed costs, launch included"), value: model.fixedCosts},
	] as const;
	const min = Math.min(0, ...scenarios.map(s => s.profit));
	const range = Math.max(...scenarios.map(s => s.revenue)) - min;
	function bar(value: number) {
		return (
			<div className={styles.track} aria-hidden="true">
				<span
					style={{
						left: `${((Math.min(value, 0) - min) / range) * 100}%`,
						width: `${(Math.abs(value) / range) * 100}%`,
					}}
				/>
				<i style={{left: `${(-min / range) * 100}%`}} />
			</div>
		);
	}
	return (
		<section className={styles.earnings}>
			{heading}
			<p>
				<strong>{model.offer}</strong> · {threshold(breakEven)}
			</p>
			{note && <p className={styles.note}>{note}</p>}
			<div className={styles.scenarios}>
				{scenarios.map(({label, volume, revenue, expenses, profit}) => (
					<div className={styles.scenario} key={label}>
						<strong>{label}</strong>
						<span>{t("Sales: {volume}", {volume: volume.toLocaleString(locale())})}</span>
						<div>
							{rich("Revenue <b>{money}</b>{bar}", {b: text => <b>{text}</b>, money: money(revenue), bar: bar(revenue)})}
						</div>
						<div className={styles.profit} data-loss={profit < 0}>
							{rich("Profit before tax <b>{money}</b>{bar}", {b: text => <b>{text}</b>, money: money(profit), bar: bar(profit)})}
						</div>
						<div>
							{t("Costs")}{" "}<b>{money(expenses)}</b>
						</div>
					</div>
				))}
			</div>
			<dl className={styles.inputs}>
				<div>
					<dt>{t("Unit of sale")}</dt>
					<dd>{model.unit}</dd>
				</div>
				{inputs.map(({key, label, value}) => (
					<div key={key}>
						<dt>{label}</dt>
						<dd>
							{money(value)}
							{model.assumed?.includes(key) && <small>{t("assumption")}</small>}
						</dd>
					</div>
				))}
			</dl>
			<details open={full}>
				<summary>{t("How the scenarios are calculated")}</summary>
				<p>{model.assumptions}</p>
				{model.sources.map(({url, title, detail}, i) => (
					<p key={i}>
						<a href={url} target="_blank" rel="noopener noreferrer nofollow">
							{title}
						</a>{" "}
						— {detail}
					</p>
				))}
			</details>
		</section>
	);
}
