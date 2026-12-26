"use client";
import {useId} from "react";
import {dotGrid} from "../../dot-grid";
import {useViewportMotion} from "../../use-viewport-motion";
import type {CSSProperties, HTMLAttributes, ReactNode} from "react";
import {cn} from "../../utils";
import {AlertIcon, CheckIcon} from "../../ui-icons";
import {AtmosphereLink, type AtmosphereLinkComponent} from "../AtmosphereButton";
import base from "../../atmosphere-base.module.css";
import styles from "./data.module.css";
import {intlLocale, uiText} from "../../locale";
const percentFormat = () => new Intl.NumberFormat(intlLocale(), {style: "percent", maximumFractionDigits: 0});
export type AtmosphereStatusTone = "neutral" | "pending" | "success" | "warning" | "danger" | "info";
export type AtmosphereStatusBadgeProps = HTMLAttributes<HTMLSpanElement> & {
	tone?: AtmosphereStatusTone;
	announce?: boolean;
};
export function AtmosphereStatusBadge({
	tone = "neutral",
	announce = false,
	className,
	children,
	...props
}: AtmosphereStatusBadgeProps) {
	const {ref} = useViewportMotion<HTMLSpanElement>(tone, tone === "pending", null);
	return (
		<span
			{...props}
			ref={ref}
			role={announce ? "status" : props.role}
			className={cn(base.base, styles.status, className)}
			data-tone={tone}
		>
			<span className={styles.dot} aria-hidden="true">
				{tone === "pending" ? (
					<svg
						className={styles.spinner}
						width="16"
						height="16"
						viewBox="0 0 16 16"
						fill="none"
						focusable="false"
					>
						<circle
							cx="8"
							cy="8"
							r="5"
							stroke="currentColor"
							strokeWidth="1.5"
							strokeDasharray="17 14.4"
							strokeLinecap="round"
						/>
					</svg>
				) : tone === "success" ? (
					<CheckIcon size={16} />
				) : tone === "danger" ? (
					<AlertIcon size={16} />
				) : (
					""
				)}
			</span>
			{children}
		</span>
	);
}
export type AtmosphereTechnicalMetricProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	label: ReactNode;
	value: ReactNode;
	unit?: ReactNode;
	hint?: ReactNode;
	emptyLabel?: ReactNode;
	animate?: boolean;
	duration?: number;
	delay?: number;
	locale?: string;
	formatOptions?: Intl.NumberFormatOptions;
};
export function AtmosphereTechnicalMetric({
	label,
	value,
	unit,
	hint,
	emptyLabel = "—",
	animate = true,
	duration = 1300,
	delay = 0,
	locale = intlLocale(),
	formatOptions,
	className,
	...props
}: AtmosphereTechnicalMetricProps) {
	const numeric = typeof value === "number" && Number.isFinite(value);
	const {ref, progress} = useViewportMotion<HTMLDivElement>(
		numeric ? value : "empty",
		animate && numeric,
		duration,
		delay
	);
	const formatter = new Intl.NumberFormat(locale, formatOptions);
	const finalValue = numeric ? formatter.format(value) : (value ?? emptyLabel);
	return (
		<div {...props} ref={ref} className={cn(base.base, styles.metric, className)}>
			<div className={styles.label}>{label}</div>
			<div className={styles.value}>
				{numeric ? (
					<>
						<span aria-hidden="true" data-count-value>
							{formatter.format(value * progress)}
						</span>
						<span className={base.srOnly}>{finalValue}</span>
					</>
				) : (
					finalValue
				)}
				{value != null && unit != null ? <span className={styles.unit}> {unit}</span> : null}
			</div>
			{hint && <div className={styles.hint}>{hint}</div>}
		</div>
	);
}
export type AtmosphereBarcodeMeterProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	label: string;
	value: number | null;
	min?: number;
	max?: number;
	kind?: "meter" | "progress";
	animate?: boolean;
	duration?: number;
	valueText?: string;
	emptyLabel?: string;
};
export function AtmosphereBarcodeMeter({
	label,
	value,
	min = 0,
	max = 100,
	kind = "meter",
	animate = true,
	duration = 1300,
	valueText,
	emptyLabel = uiText("Нет данных"),
	className,
	style,
	...props
}: AtmosphereBarcodeMeterProps) {
	const valid =
		Number.isFinite(min) &&
		Number.isFinite(max) &&
		max > min &&
		value !== null &&
		Number.isFinite(value);
	const clamped = valid ? Math.min(max, Math.max(min, value!)) : undefined;
	const percent = clamped === undefined ? 0 : ((clamped - min) / (max - min)) * 100;
	const {ref, progress} = useViewportMotion<HTMLDivElement>(
		`${kind}:${clamped}`,
		animate,
		kind === "progress" && !valid ? null : duration
	);
	return (
		<div {...props} ref={ref} className={cn(base.base, styles.meter, className)}>
			<div className={styles.meterHeader}>
				<span>{label}</span>
				<span>{valid ? (valueText ?? percentFormat().format(percent / 100)) : emptyLabel}</span>
			</div>
			<div
				className={styles.barcode}
				role={
					valid
						? kind === "meter"
							? "meter"
							: "progressbar"
						: kind === "progress"
							? "progressbar"
							: undefined
				}
				aria-label={label}
				aria-valuemin={valid ? min : undefined}
				aria-valuemax={valid ? max : undefined}
				aria-valuenow={clamped}
				aria-valuetext={valid ? valueText : undefined}
				style={{...style, "--meter-fill": `${percent * progress}%`} as CSSProperties}
				data-empty={!valid}
				data-indeterminate={(kind === "progress" && !valid) || undefined}
			/>
		</div>
	);
}
export type AtmosphereDataRowProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
	title: ReactNode;
	description?: ReactNode;
	leading?: ReactNode;
	value?: ReactNode;
	selected?: boolean;
	action?: ReactNode;
	href?: string;
	onSelect?: () => void;
	linkComponent?: AtmosphereLinkComponent;
	disabled?: boolean;
};
export function AtmosphereDataRow({
	title,
	description,
	leading,
	value,
	selected,
	action,
	href,
	onSelect,
	linkComponent,
	disabled,
	className,
	...props
}: AtmosphereDataRowProps) {
	const content = (
		<>
			{leading && (
				<span className={styles.leading} aria-hidden="true">
					{leading}
				</span>
			)}
			<span className={styles.rowCopy}>
				<strong>{title}</strong>
				{description && <span className={styles.hint}>{description}</span>}
			</span>
			{value != null && <span className={styles.rowValue}>{value}</span>}
			{selected && (
				<span className={styles.rowCheck} aria-hidden="true">
					<CheckIcon size={16} />
				</span>
			)}
		</>
	);
	return (
		<div
			{...props}
			className={cn(base.base, styles.row, className)}
			data-selected={selected || undefined}
		>
			{href ? (
				<AtmosphereLink
					href={href}
					variant="text"
					linkComponent={linkComponent}
					aria-current={selected ? "page" : undefined}
					className={styles.rowMain}
				>
					{content}
				</AtmosphereLink>
			) : onSelect ? (
				<button
					type="button"
					disabled={disabled}
					onClick={onSelect}
					aria-pressed={selected}
					className={styles.rowMain}
				>
					{content}
				</button>
			) : (
				<div className={styles.rowMain}>{content}</div>
			)}
			{action && <div className={styles.rowAction}>{action}</div>}
		</div>
	);
}
export type AtmosphereChartDatum = {label: string; value: number | null};
export type AtmosphereMetricChartProps = HTMLAttributes<HTMLElement> & {
	title: string;
	data: readonly AtmosphereChartDatum[];
	unit: string;
	kind?: "bar" | "line";
	tableLabel?: string;
	emptyLabel?: string;
	valueLabel?: string;
	locale?: string;
	animate?: boolean;
	duration?: number;
	curve?: "linear" | "smooth";
	lineStyle?: "solid" | "dashed" | "dotted";
	barFill?: "solid" | "dots";
	dotSpacing?: number;
	dotRadius?: number;
};

type Point = {x: number; y: number};
/** Monotone cubic interpolation: rounded curves without invented peaks between data. */
function chartPath(points: Point[], smooth: boolean) {
	if (!points.length) return "";
	const start = `M${points[0]!.x},${points[0]!.y}`;
	if (!smooth || points.length < 3)
		return (
			start +
			points
				.slice(1)
				.map(p => `L${p.x},${p.y}`)
				.join(" ")
		);
	const slopes = points.slice(1).map((p, i) => (p.y - points[i]!.y) / (p.x - points[i]!.x));
	const tangents = points.map((_, i) =>
		i === 0
			? slopes[0]!
			: i === points.length - 1
				? slopes.at(-1)!
				: slopes[i - 1]! * slopes[i]! <= 0
					? 0
					: 2 / (1 / slopes[i - 1]! + 1 / slopes[i]!)
	);
	return (
		start +
		points
			.slice(1)
			.map((p, i) => {
				const previous = points[i]!,
					dx = (p.x - previous.x) / 3;
				return `C${previous.x + dx},${previous.y + dx * tangents[i]!} ${p.x - dx},${p.y - dx * tangents[i + 1]!} ${p.x},${p.y}`;
			})
			.join(" ")
	);
}
export function AtmosphereMetricChart({
	title,
	data,
	unit,
	kind = "bar",
	tableLabel = uiText("Таблица данных"),
	emptyLabel = uiText("Нет данных"),
	valueLabel = uiText("Значение"),
	locale = intlLocale(),
	animate = true,
	duration = 1500,
	curve = "linear",
	lineStyle = "solid",
	barFill = "solid",
	dotSpacing = 8,
	dotRadius = 2.6,
	className,
	...props
}: AtmosphereMetricChartProps) {
	const id = useId();
	const {ref, progress} = useViewportMotion<HTMLElement>(
		JSON.stringify([data, kind, curve, barFill, lineStyle]),
		animate,
		duration
	);
	const spacing = Number.isFinite(dotSpacing) ? Math.max(2, dotSpacing) : 8;
	const radius = Number.isFinite(dotRadius) ? Math.max(0.1, Math.min(spacing / 2, dotRadius)) : 2.6;
	const valid = data.map(d => ({
		...d,
		value: d.value !== null && Number.isFinite(d.value) ? d.value : null,
	}));
	const values = valid.flatMap(d => (d.value === null ? [] : [d.value]));
	const low = Math.min(0, ...values),
		high = Math.max(1, ...values),
		span = high - low;
	const y = (v: number) => 180 - ((v - low) / span) * 160;
	const x = (i: number) => 48 + ((i + 0.5) * 504) / Math.max(1, data.length);
	const zero = y(0);
	const fmt = new Intl.NumberFormat(locale, {maximumFractionDigits: 2});
	const segments: Point[][] = [];
	let segment: Point[] = [];
	valid.forEach((d, i) => {
		if (d.value === null) {
			if (segment.length) segments.push(segment);
			segment = [];
		} else segment.push({x: x(i), y: y(d.value)});
	});
	if (segment.length) segments.push(segment);
	return (
		<figure
			{...props}
			ref={ref}
			className={cn(base.base, styles.chart, className)}
			data-curve={curve}
			data-line-style={lineStyle}
			data-bar-fill={barFill}
		>
			<figcaption className={styles.chartTitle}>
				{title}
				<span className={styles.hint}>{unit}</span>
			</figcaption>
			{values.length ? (
				<>
					<div className={styles.range}>
						{fmt.format(low)} — {fmt.format(high)} {unit}
					</div>
					<svg className={styles.plot} viewBox="0 0 600 218" aria-hidden="true">
						<defs>
							<clipPath id={`${id}-reveal`}>
								<rect width={600 * progress} height="218" />
							</clipPath>
						</defs>
						<line x1="48" x2="560" y1={zero} y2={zero} className={styles.axis} />
						{kind === "bar" ? (
							valid.map((d, i) => {
								if (d.value === null) return null;
								const width = Math.min(44, 360 / valid.length);
								const height = Math.abs(y(d.value) - zero);
								const left = x(i) - width / 2;
								if (barFill === "dots") {
									return (
										<g
											key={i}
											data-chart-bar
											data-height={height}
											data-width={width}
											transform={`translate(${left} ${zero})`}
											fill="currentColor"
										>
											{dotGrid(width, height, spacing, radius).map((dot, j) => {
												// Grow complete circles away from zero; never clip the animated field.
												const growth = Math.max(
													0,
													Math.min(
														1,
														(progress * (height + spacing) - dot.y) / spacing
													)
												);
												return (
													<circle
														key={j}
														cx={dot.x}
														cy={d.value! < 0 ? dot.y : -dot.y}
														r={dot.r * growth}
													/>
												);
											})}
										</g>
									);
								}
								return (
									<rect
										key={i}
										data-chart-bar
										x={left}
										y={Math.min(zero, zero + (y(d.value) - zero) * progress)}
										width={width}
										height={height * progress}
										fill="currentColor"
									/>
								);
							})
						) : (
							<g clipPath={`url(#${id}-reveal)`}>
								{segments.map((points, i) => (
									<path
										key={i}
										data-chart-line
										d={chartPath(points, curve === "smooth")}
										fill="none"
										stroke="currentColor"
										strokeWidth="3"
										strokeLinecap="round"
										strokeLinejoin="round"
										strokeDasharray={
											lineStyle === "dashed"
												? "10 7"
												: lineStyle === "dotted"
													? "1 7"
													: undefined
										}
									/>
								))}
								{valid.map((d, i) =>
									d.value === null ? null : (
										<circle
											key={i}
											cx={x(i)}
											cy={y(d.value)}
											r="3"
											fill="currentColor"
										/>
									)
								)}
							</g>
						)}
					</svg>
					{valid.length <= 12 && (
						<div className={styles.chartLabels} aria-hidden="true">
							{valid.map((d, i) => (
								<span key={i}>{d.label}</span>
							))}
						</div>
					)}
				</>
			) : (
				<p>{emptyLabel}</p>
			)}
			<details className={styles.table}>
				<summary>{tableLabel}</summary>
				<table>
					<caption>
						{title} · {unit}
					</caption>
					<thead>
						<tr>
							<th scope="col">{tableLabel}</th>
							<th scope="col">{valueLabel}</th>
						</tr>
					</thead>
					<tbody>
						{valid.map((d, i) => (
							<tr key={i}>
								<th scope="row">{d.label}</th>
								<td>{d.value === null ? "—" : fmt.format(d.value)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</details>
		</figure>
	);
}
