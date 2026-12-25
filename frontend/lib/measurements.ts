/* Measurements of projects: how the numbers read and which of them can be compared. */
import type {Measurement, MeasurementMetric, ProjectType, Verdict} from "./api";
import {agentTrouble, computerOf, computersOf, type AutomationState} from "./automation";
import {locale, t} from "./language";

const units: Record<MeasurementMetric["unit"], string> = {
	fps: "FPS",
	get ms() { return t("ms"); },
	get s() { return t("s"); },
	get mb() { return t("MB"); },
	get kb() { return t("KB"); },
	percent: "%",
	count: "",
	score: "",
};

/** The same digits as in the comments and messages of the API (`measurements.rs`). */
export function formatNumber(value: number): string {
	const size = Math.abs(value);
	return new Intl.NumberFormat(locale(), {maximumFractionDigits: size >= 100 ? 0 : size >= 10 ? 1 : 2}).format(value);
}

/** "48 FPS", "9.1 ms". */
export function formatMeasured({unit}: Pick<MeasurementMetric, "unit">, value: number): string {
	return units[unit] ? `${formatNumber(value)}\u00a0${units[unit]}` : formatNumber(value);
}

/** "−20%"; nothing when there is no percent of zero. */
export function changeText(before: number, value: number): string {
	if (!before) return "";
	const percent = Math.round(((value - before) / Math.abs(before)) * 100);
	return percent === 0 ? "0%" : `${percent < 0 ? "−" : "+"}${Math.abs(percent)}%`;
}

/** From and to of a chart: at least a tenth of the value to each side, or the noise of a steady metric would look like a fall. */
export function chartScale(values: number[]): [number, number] {
	const [low, high] = [Math.min(...values), Math.max(...values)];
	const pad = Math.max(0, high * 0.2 - (high - low)) / 2;
	return [Math.max(0, low - pad), high + pad];
}

/** Round marks of the axis around the scale, at most seven. */
export function chartTicks(values: number[]): number[] {
	const [low, high] = chartScale(values);
	if (low === high) return [low, low + 1];
	const power = 10 ** Math.floor(Math.log10((high - low) / 5));
	const step = power * ([1, 2, 5].find(size => (high - low) / (size * power) <= 5) ?? 10);
	const first = Math.floor(low / step);
	return Array.from({length: Math.ceil(high / step) - first + 1}, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

export const verdictNames: Record<Verdict, string> = {get better() { return t("better"); }, get worse() { return t("worse"); }, get same() { return t("no change"); }};
export const verdictTones = {better: "success", worse: "destructive", same: "secondary"} as const;

/** Only these types have their list of metrics. */
export const isMeasured = (type: ProjectType | null | undefined) => type === "game" || type === "app" || type === "site";

/** Measurements by one script on one computer; numbers of different lines are not compared. The latest line goes first. */
export function linesOf(measurements: Measurement[]): {id: string; name: string; items: Measurement[]}[] {
	const lines = new Map<string, Measurement[]>();
	for (const item of measurements.toReversed()) lines.set(item.line, [item, ...(lines.get(item.line) ?? [])]);
	return [...lines].map(([id, items]) => {
		const {computer, scenario} = items[items.length - 1];
		return {id, name: t("{computer} · scenario {scenario}", {computer, scenario}), items};
	});
}

/** The page of a commit; only GitHub addresses are known. */
export function commitUrl(repository: string | null | undefined, sha: string): string | null {
	const match = repository?.match(/^https:\/\/github\.com\/[^/]+\/[^/]+?(?:\.git)?\/?$/);
	return match ? `${repository!.replace(/(?:\.git)?\/?$/, "")}/commit/${sha}` : null;
}

/** Why an agent would not measure the project now, or null when it would. */
export function measureTrouble(state: AutomationState, agentId: string, projectId: string): string | null {
	const trouble = agentTrouble(state, agentId, projectId);
	if (trouble) return trouble;
	const computer = computerOf(state, projectId);
	if (computer?.measurements) return null;
	const name = computersOf(state).length > 1 ? t(" on “{name}”", {name: computer?.name}) : "";
	return t("Update the Domovoi app{name}: this version cannot take measurements yet.", {name});
}

/** The text of an issue about a metric that got worse. */
export function issueAbout(metric: MeasurementMetric, item: Measurement): {title: string; description: string} {
	const {value, before} = item.values[metric.id];
	const culprit = item.culprits.find(found => found.metric === metric.id);
	const change = before ? `${formatMeasured(metric, before.value)} → ${formatMeasured(metric, value)}` : formatMeasured(metric, value);
	const lines = [
		t("A measurement shows that “{name}” got worse: {change}.", {name: metric.name, change}),
		"",
		t("- Measured at commit `{sha}` {subject}", {sha: item.commit.sha, subject: item.commit.subject}),
	];
	if (culprit?.commit) lines.push(t("- Likely cause: commit `{sha}` {subject}", {sha: culprit.commit.sha, subject: culprit.commit.subject}));
	else if (culprit?.note) lines.push(t("- Commit not found: {note}", {note: culprit.note}));
	lines.push(t("- Computer: {computer}", {computer: item.computer}), "", t("Find the cause and bring the metric back to its previous value."));
	return {title: t("Fix regression: {name}", {name: metric.name}), description: lines.join("\n")};
}
