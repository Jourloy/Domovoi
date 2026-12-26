"use client";
import {
	createContext,
	useContext,
	useId,
	useMemo,
	type ComponentProps,
	type ComponentType,
	type CSSProperties,
	type ReactNode,
} from "react";
import * as RechartsPrimitive from "recharts";
import type {TooltipValueType} from "recharts";
import {cn} from "../../utils";
import styles from "./chart.module.css";
import {intlLocale} from "../../locale";

type TooltipNameType = number | string;

/**
 * Per series: the name (`label`), an optional icon and the colour. The colour is either one value (`color`) or a
 * `theme` object; 00 has only the light theme, so `theme.light` is used and `theme.dark` is accepted but ignored.
 * A colour is any CSS colour; `var(--chart-1)` is the idiom (see "Палитра" in the passport).
 */
export type ChartConfig = Record<
	string,
	{
		label?: ReactNode;
		icon?: ComponentType;
	} & (
		| {color?: string; theme?: never}
		| {color?: never; theme: {light: string; dark?: string}}
	)
>;

type ChartContextProps = {
	config: ChartConfig;
};

const ChartContext = createContext<ChartContextProps | null>(null);

function useChart() {
	const context = useContext(ChartContext);
	if (!context) {
		throw new Error("useChart must be used within a <ChartContainer />");
	}
	return context;
}

const INITIAL_DIMENSION = {width: 320, height: 200} as const;

export type ChartContainerProps = ComponentProps<"div"> & {
	config: ChartConfig;
	children: ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
	/** Size drawn before the first measurement (server render and the first frame). */
	initialDimension?: {width: number; height: number};
};

/**
 * The frame of a chart: puts the config on the chart as `--color-<key>` variables, measures the space
 * (`ResponsiveContainer`) and styles the Recharts parts in the 00 data palette. It is 16:9 by default; give it a height
 * (`className="h-[250px] w-full"` with `aspect-auto`, or `min-h-[200px]`) so Recharts can measure on the first render.
 * `--chart-1` ... `--chart-5` (ink, muted, the product signature, two neutrals) are defined here.
 */
function ChartContainer({
	id,
	className,
	children,
	config,
	initialDimension = INITIAL_DIMENSION,
	...props
}: ChartContainerProps) {
	const uniqueId = useId();
	const chartId = `chart-${id ?? uniqueId.replace(/:/g, "")}`;
	const value = useMemo(() => ({config}), [config]);
	return (
		<ChartContext.Provider value={value}>
			<div
				data-slot="chart"
				data-chart={chartId}
				className={cn(styles.root, className)}
				{...props}
			>
				<ChartStyle id={chartId} config={config} />
				<RechartsPrimitive.ResponsiveContainer initialDimension={initialDimension}>
					{children}
				</RechartsPrimitive.ResponsiveContainer>
			</div>
		</ChartContext.Provider>
	);
}

/** `<style>` with `--color-<key>` for every series that has a colour; the chart elements read them as `var(--color-key)`. */
const ChartStyle = ({id, config}: {id: string; config: ChartConfig}) => {
	const colorConfig = Object.entries(config).filter(([, itemConfig]) => itemConfig.theme ?? itemConfig.color);
	if (!colorConfig.length) {
		return null;
	}
	const declarations = colorConfig
		.map(([key, itemConfig]) => {
			const color = itemConfig.theme?.light ?? itemConfig.color;
			return color ? `  --color-${key}: ${color};` : null;
		})
		.filter(Boolean)
		.join("\n");
	return <style dangerouslySetInnerHTML={{__html: `[data-chart=${id}] {\n${declarations}\n}`}} />;
};

/** Sorter that leaves the rows in the order of the series (Recharts sorts them by name unless told otherwise). */
const keepOrder = () => 0;

/**
 * The Recharts tooltip; give it `content={<ChartTooltipContent />}`. Props go to Recharts as they are, but the rows keep
 * the order of the series instead of the alphabetical order of their names (`itemSorter` is overridable).
 */
function ChartTooltip(props: ComponentProps<typeof RechartsPrimitive.Tooltip>) {
	return <RechartsPrimitive.Tooltip itemSorter={keepOrder} {...props} />;
}

export type ChartTooltipContentProps = ComponentProps<typeof RechartsPrimitive.Tooltip> &
	ComponentProps<"div"> & {
		hideLabel?: boolean;
		hideIndicator?: boolean;
		indicator?: "line" | "dot" | "dashed";
		nameKey?: string;
		labelKey?: string;
	} & Omit<RechartsPrimitive.DefaultTooltipContentProps<TooltipValueType, TooltipNameType>, "accessibilityLayer">;

/**
 * The tooltip of a chart on the shared popup surface (the same as a menu or popover): an optional label, then a row per
 * series with an indicator (`dot`, `line` or `dashed`), the name from the config and the value in Geist with tabular
 * digits, formatted for the current language. `labelKey` and `nameKey` pick another config key; `formatter` and `labelFormatter`
 * replace the text.
 */
function ChartTooltipContent({
	active,
	payload,
	className,
	indicator = "dot",
	hideLabel = false,
	hideIndicator = false,
	label,
	labelFormatter,
	labelClassName,
	formatter,
	color,
	nameKey,
	labelKey,
}: ChartTooltipContentProps) {
	const {config} = useChart();

	const tooltipLabel = useMemo(() => {
		if (hideLabel || !payload?.length) {
			return null;
		}
		const [item] = payload;
		const key = `${labelKey ?? item?.dataKey ?? item?.name ?? "value"}`;
		const itemConfig = getPayloadConfigFromPayload(config, item, key);
		const value =
			!labelKey && typeof label === "string" ? (config[label]?.label ?? label) : itemConfig?.label;

		if (labelFormatter) {
			return (
				<div data-slot="chart-tooltip-label" className={cn(styles.tooltipLabel, labelClassName)}>
					{labelFormatter(value, payload)}
				</div>
			);
		}
		if (!value) {
			return null;
		}
		return (
			<div data-slot="chart-tooltip-label" className={cn(styles.tooltipLabel, labelClassName)}>
				{value}
			</div>
		);
	}, [label, labelFormatter, payload, hideLabel, labelClassName, config, labelKey]);

	if (!active || !payload?.length) {
		return null;
	}

	const nestLabel = payload.length === 1 && indicator !== "dot";

	return (
		<div
			data-slot="chart-tooltip-content"
			// Moving between points with the arrow keys changes this element, so a screen reader says the new values.
			role="status"
			className={cn(styles.tooltip, className)}
		>
			{!nestLabel ? tooltipLabel : null}
			<div className={styles.tooltipItems}>
				{payload
					.filter(item => item.type !== "none")
					.map((item, index) => {
						const key = `${nameKey ?? item.name ?? item.dataKey ?? "value"}`;
						const itemConfig = getPayloadConfigFromPayload(config, item, key);
						const indicatorColor = color ?? item.payload?.fill ?? item.color;
						return (
							<div key={index} className={styles.tooltipItem} data-indicator={indicator}>
								{formatter && item?.value !== undefined && item.name ? (
									formatter(item.value, item.name, item, index, item.payload)
								) : (
									<>
										{itemConfig?.icon ? (
											<itemConfig.icon />
										) : (
											!hideIndicator && (
												<div
													className={styles.indicator}
													data-indicator={indicator}
													data-nested={nestLabel ? "true" : undefined}
													style={
														{
															"--color-bg": indicatorColor,
															"--color-border": indicatorColor,
														} as CSSProperties
													}
												/>
											)
										)}
										<div className={styles.tooltipBody} data-nested={nestLabel ? "true" : undefined}>
											<div className={styles.tooltipName}>
												{nestLabel ? tooltipLabel : null}
												<span className={styles.tooltipSeries}>{itemConfig?.label ?? item.name}</span>
											</div>
											{item.value != null && (
												<span className={styles.tooltipValue}>
													{typeof item.value === "number" ? new Intl.NumberFormat(intlLocale()).format(item.value) : String(item.value)}
												</span>
											)}
										</div>
									</>
								)}
							</div>
						);
					})}
			</div>
		</div>
	);
}

/**
 * The Recharts legend; give it `content={<ChartLegendContent />}`. Props go to Recharts as they are, but the names keep
 * the order of the series instead of the alphabetical order of their keys (`itemSorter` is overridable).
 */
function ChartLegend(props: ComponentProps<typeof RechartsPrimitive.Legend>) {
	return <RechartsPrimitive.Legend itemSorter={null} {...props} />;
}

export type ChartLegendContentProps = ComponentProps<"div"> & {
	hideIcon?: boolean;
	nameKey?: string;
} & RechartsPrimitive.DefaultLegendContentProps;

/** The legend: a swatch (or the icon of the config) and the name of every series, wrapped on a narrow chart. */
function ChartLegendContent({
	className,
	hideIcon = false,
	payload,
	verticalAlign = "bottom",
	nameKey,
}: ChartLegendContentProps) {
	const {config} = useChart();
	if (!payload?.length) {
		return null;
	}
	return (
		<div
			data-slot="chart-legend-content"
			data-vertical-align={verticalAlign}
			className={cn(styles.legend, className)}
		>
			{payload
				.filter(item => item.type !== "none")
				.map((item, index) => {
					const key = `${nameKey ?? item.dataKey ?? "value"}`;
					const itemConfig = getPayloadConfigFromPayload(config, item, key);
					return (
						<div key={index} className={styles.legendItem}>
							{itemConfig?.icon && !hideIcon ? (
								<itemConfig.icon />
							) : (
								<div className={styles.legendSwatch} style={{backgroundColor: item.color}} />
							)}
							{itemConfig?.label ?? item.value}
						</div>
					);
				})}
		</div>
	);
}

/** Finds the config entry of a tooltip or legend item: by the key, or by the value the item carries under that key. */
function getPayloadConfigFromPayload(config: ChartConfig, payload: unknown, key: string) {
	if (typeof payload !== "object" || payload === null) {
		return undefined;
	}
	const payloadPayload =
		"payload" in payload && typeof payload.payload === "object" && payload.payload !== null
			? payload.payload
			: undefined;

	let configLabelKey: string = key;
	if (key in payload && typeof payload[key as keyof typeof payload] === "string") {
		configLabelKey = payload[key as keyof typeof payload] as string;
	} else if (
		payloadPayload &&
		key in payloadPayload &&
		typeof payloadPayload[key as keyof typeof payloadPayload] === "string"
	) {
		configLabelKey = payloadPayload[key as keyof typeof payloadPayload] as string;
	}
	return configLabelKey in config ? config[configLabelKey] : config[key];
}

export {ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent, ChartStyle};
