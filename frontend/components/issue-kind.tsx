import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import type {GoalProgress, IssueKind} from "@/lib/api";
import {labelGrids} from "@/lib/labels";
import {t} from "@/lib/language";
import {cells} from "./label";
import styles from "./issues.module.css";

const icons = {task: "document", evaluation: "review", measurement: "analytics", video: "video-clip", set: "layers"} as const;
/** A paper plane: the catalog has no picture of a post going out to a channel. */
const plane = [
	"................",
	".............##.",
	"...........####.",
	"........###.##..",
	".....###...#.#..",
	"...##.....#.#...",
	".##......#..#...",
	"..##....#...#...",
	"....##.#...#....",
	"......#....#....",
	".......#...#....",
	".......#..#.....",
	"........#.#.....",
	"........##......",
	".........#......",
	"................",
];
/** Two bubbles of a talk: the client's and ours. */
const bubbles = [
	"................",
	".##########.....",
	".#........#.....",
	".#.######.#.....",
	".#........#####.",
	".#.####...#...#.",
	".#........###.#.",
	".###.######.#.#.",
	"...#.#......#.#.",
	"...###.#.####.#.",
	".......#......#.",
	".......####.###.",
	"..........#.#...",
	"..........###...",
	"................",
	"................",
];
const paths = {
	post: cells(plane, "#"),
	goal: cells(labelGrids.flag, "#") + cells(labelGrids.flag, "+"),
	model: "M7 1h2v1h2v1h2v1h2v8h-2v1h-2v1H9v1H7v-1H5v-1H3v-1H1V4h2V3h2V2h2zM7 2v1H5v1H3v1h2v1h2v1h2V6h2V5h2V4h-2V3H9V2zM2 6v5h2v1h2v1h1V8H5V7H3V6zM9 8v5h1v-1h2v-1h2V6h-1v1h-2v1z",
	animation: "M1 4h2v1H1zm2 3h3v1H3zm-2 3h2v1H1zm6-8h2v1h1v1h1v1h1v1h1v1h2v2h-2v1h-1v1h-1v1h-1v1H9v1H7zM4 3h1v3H4zm0 6h1v4H4z",
	reference: "M1 2h14v12H1zM2 3v7h1V9h1V8h1V7h1v1h1v1h1v1h1V9h1V8h1v1h1v1h1v1h1V3zM10 4h2v2h-2z",
	article: "M2 1h12v14H2zM3 2v12h10V2zM4 3h8v4H4zM4 8h8v1H4zM4 10h8v1H4zM4 12h5v1H4z",
	deal: cells(bubbles, "#"),
	asset: "M6 1h4v2h3v3h2v4h-2v3h-3v2H6v-2H3v-3H1V6h2V3h3zM6 3v2H4v2H3v2h1v2h2v2h4v-2h2V9h1V7h-1V5h-2V3zM7 5h2v2h2v2H9v2H7V9H5V7h2z",
};

export function IssueMark({kind}: {kind: IssueKind}) {
	if (kind in icons) return <AtmosphereIcon name={icons[kind as keyof typeof icons]} motion="never" size={16} />;
	return (
		<svg width="16" height="16" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
			<path fill="currentColor" fillRule="evenodd" d={paths[kind as keyof typeof paths]} />
		</svg>
	);
}

const feather = [
	"................",
	"...........####.",
	".........##+++#.",
	".......##+++++#.",
	"......#+++++#+#.",
	".....#+++++#++#.",
	"....#+++++#++#..",
	"....#++++#+++#..",
	"...#++++#+++#...",
	"...#+++#++++#...",
	"...#++#++###....",
	"...#+#+++#......",
	"...##+###.......",
	"..####..........",
	".##.............",
	"................",
];

/** An issue that needs no heavy program, so agents take it while others wait for a slot. */
export function LightMark() {
	return (
		<span className={styles.light} title={t("Needs no heavy programs: an agent can take this issue while others wait for a slot")}>
			<svg width="16" height="16" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
				<path fill="currentColor" opacity="0.25" d={cells(feather, "+")} />
				<path fill="currentColor" d={cells(feather, "#")} />
			</svg>
			{t("Light")}
		</span>
	);
}

export function GoalSteps({progress}: {progress?: GoalProgress | null}) {
	if (!progress?.total) return null;
	const {done, total} = progress;
	return (
		<span className={styles.steps}>
			<span className={styles.track} aria-hidden="true"><span style={{width: `${100 * done / total}%`}} /></span>
			{t("Steps · {done} of {total}", {done, total})}
		</span>
	);
}
