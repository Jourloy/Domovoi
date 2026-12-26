import {useState} from "react";
import {Button} from "@/components/cast/button";
import {preferencesByPopularity, type MarketReport} from "@/lib/analyses";
import {rich, t} from "@/lib/language";
import app from "./app.module.css";
import styles from "./analyses.module.css";

function point(index: number, radius: number) {
	const angle = (index * Math.PI) / 3;
	return {x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius};
}

function polygon(radii: number[]) {
	return radii
		.map((radius, i) => {
			const {x, y} = point(i, radius);
			return `${x},${y}`;
		})
		.join(" ");
}

type Selection = number | "all" | null;

function Radar({shares, selected}: {shares: number[]; selected: Selection}) {
	const radii = shares.map(share => share * 114);
	return (
		<svg viewBox="-150 -150 300 300" className={styles.radar} aria-hidden="true">
			{[0.25, 0.5, 0.75, 1].map(scale => (
				<polygon
					key={scale}
					points={polygon(shares.map(() => scale * 114))}
					stroke="var(--a00-border)"
					fill="none"
				/>
			))}
			{shares.map((_, i) => {
				const {x, y} = point(i, 114);
				return (
					<line
						key={i}
						x2={x}
						y2={y}
						stroke={selected === i ? "currentColor" : "var(--a00-border)"}
					/>
				);
			})}
			<polygon
				points={polygon(radii)}
				fill="currentColor"
				fillOpacity=".2"
				stroke="currentColor"
				strokeWidth={2}
			/>
			{radii.map((radius, i) => {
				const {x, y} = point(i, radius);
				const label = point(i, 134);
				return (
					<g key={i}>
						<circle
							cx={x}
							cy={y}
							r={selected === i ? 6 : 3.5}
							fill="currentColor"
							stroke="var(--a00-surface)"
						/>
						<rect
							x={label.x - 12}
							y={label.y - 12}
							width={24}
							height={24}
							fill={selected === i ? "currentColor" : "var(--a00-signature-soft)"}
						/>
						<text
							{...label}
							dy=".35em"
							textAnchor="middle"
							fontSize={14}
							fontWeight={600}
							fill={selected === i ? "var(--a00-surface)" : "currentColor"}
						>
							{i + 1}
						</text>
					</g>
				);
			})}
		</svg>
	);
}

export function Preferences({data}: {data: MarketReport["preferences"]}) {
	const [selected, setSelected] = useState<Selection>(null);
	const [limit, setLimit] = useState(6);
	const axes = preferencesByPopularity(data);
	const radar = axes.length === 6;
	const active = typeof selected === "number" ? axes[selected] : undefined;
	const reviews = active?.hits ?? data.reviews;
	function show(index: Selection) {
		setSelected(index === selected ? null : index);
		setLimit(6);
	}
	return (
		<>
			<p>{data.method}</p>
			{axes.length ? (
				<>
					<p>
						{rich("The sample has <b>{length}</b> reviews. Each share shows how often they praise a quality. One review can praise several at once.", {b: text => <b>{text}</b>, length: data.reviews.length})}
					</p>
					<div className={radar ? styles.chart : undefined}>
						{radar ? (
							<figure>
								<Radar shares={axes.map(axis => axis.share)} selected={selected} />
								<figcaption className={app.muted}>
									{t("The center is 0%, the outer points are 100%.")}
								</figcaption>
							</figure>
						) : null}
						<div>
							{axes.map(({label, hits, share}, i) => (
								<button
									key={label}
									type="button"
									className={styles.axis}
									onClick={() => show(i)}
									aria-pressed={selected === i}
									aria-controls="review-sample"
								>
									<span>{i + 1}</span>
									<span>
										{label}
										<span className={styles.track}>
											<span style={{width: `${share * 100}%`}} />
										</span>
									</span>
									<span className={app.muted}>
										{t("{length} of {length2}", {length: hits.length, length2: data.reviews.length})}
									</span>
									<strong>{Math.round(share * 100)}%</strong>
								</button>
							))}
							<p className={app.muted}>{t("Select a quality to see examples.")}</p>
						</div>
					</div>
				</>
			) : null}
			{!radar ? (
				<p className={styles.notice}>
					{t("The chart needs reviews that mention six different strengths, and there were not enough.")}
				</p>
			) : null}
			<div id="review-sample" className={app.stack}>
				{data.reviews.length ? (
					<Button
						variant="outline"
						className={styles.submit}
						aria-expanded={selected !== null}
						onClick={() => show(selected === null ? "all" : null)}
					>
						{selected === null
							? t("Show all reviews ({length})", {length: data.reviews.length})
							: t("Hide reviews")}
					</Button>
				) : null}
				{selected !== null ? (
					<>
						<h3 className={app.h3} aria-live="polite">
							{active?.label ?? t("All reviews")} · {reviews.length}
						</h3>
						<div className={styles.findings}>
							{reviews.slice(0, limit).map(({url, product, detail}, i) => (
								<div key={i}>
									<strong>
										<a href={url} target="_blank" rel="noopener noreferrer nofollow">
											{product} ↗
										</a>
									</strong>
									<p>{detail}</p>
								</div>
							))}
						</div>
						{limit < reviews.length ? (
							<Button
								variant="outline"
								className={styles.submit}
								onClick={() => setLimit(limit + 6)}
							>
								{t("More reviews")}
							</Button>
						) : null}
					</>
				) : null}
			</div>
		</>
	);
}
