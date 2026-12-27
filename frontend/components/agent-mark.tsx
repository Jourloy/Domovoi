import type {CSSProperties} from "react";
import styles from "./agent-mark.module.css";

/*
 * The agents as one pixel ghost (00.md §9.1): the same shape and face, only the colours differ. 1, 2 and 3 are the
 * head, which is the body's colour for everyone but Antigravity.
 * The tray app draws the same grids: Domovoi/desktop/src/ui/marks.js.
 */
export const small = [
	"................",
	"......2222......",
	"....11222233....",
	"...1112222333...",
	"..111122223333..",
	"..111122223333..",
	".111wwbbbbww333.",
	".111wkbbbbkw333.",
	".bbbwwbbbbwwbbb.",
	".bbbbbwbbwbbbbb.",
	".bbbbbbwwbbbbbb.",
	".bbbbbbbbbbbbbb.",
	".bbbbbbbbbbbbbb.",
	".bbbbb....bbbbb.",
	"..bbb......bbb..",
	"................",
];
/** The portrait is 32 × 32: this ghost starts at row 4, its eyes are drawn apart so that they can blink. */
export const ghost = [
	"..............2222..............",
	"...........1122222233...........",
	"..........111222222333..........",
	".........11112222223333.........",
	"........1111122222233333........",
	".......111111222222333333.......",
	".......111111222222333333.......",
	".......111111bbbbbb333333.......",
	"......11111bbbbbbbbbb33333......",
	"......1111bbbbbbbbbbbb3333......",
	"......11bbbbbbbbbbbbbbbb33......",
	"......bbbbbbbbbbbbbbbbbbbb......",
	"......bbbbbbbbbbbbbbbbbbbb......",
	"......bbbbbbbbwbbwbbbbbbbb......",
	"......bccbbbbbbwwbbbbbbccb......",
	"......bbbbbbbbbbbbbbbbbbbb......",
	"......bbbbbbbbbbbbbbbbbbbb......",
	"......bbbbbbbbb..bbbbbbbbb......",
	"......bbbbbbb......bbbbbbb......",
	"......bbbbbb........bbbbbb......",
	".......bbb............bbb.......",
];
export const open = [".www......www.", "wwwww....wwwww", "wwkkw....wkkww", "wwkkw....wkkww", ".www......www."];
export const closed = ["w..w......w..w", ".ww........ww."];
const half = [8, 14, 16, 20, 22, 24, 26, 26, 28, 30, 30, 30, 32, 32, 32, 32];
/** The width of each row of the round backdrop. */
export const backdrop = [...half, ...half.toReversed()];

export const marks = {
	claude: {
		b: "#d97757",
		1: "#d97757",
		2: "#d97757",
		3: "#d97757",
		k: "#3b1a10",
		c: "#f6c3b0",
		s: "#eebfac",
		d: "#f8e2d8",
	},
	codex: {
		b: "#6672fb",
		1: "#6672fb",
		2: "#6672fb",
		3: "#6672fb",
		k: "#17135e",
		c: "#b9bbff",
		s: "#c3c6ff",
		d: "#e4e5ff",
	},
	antigravity: {
		b: "#3186ff",
		1: "#00b95c",
		2: "#fbbc04",
		3: "#fc413d",
		k: "#10264d",
		c: "#a9ceff",
		s: "#b4d2fb",
		d: "#e0edff",
	},
};

type Mark = keyof typeof marks;

/** The mark an agent goes by; its name may say more than that, such as "Claude on the laptop". */
export function agentMark(name: string): Mark | undefined {
	const words = name.toLowerCase().split(/[^a-z]+/);
	return (Object.keys(marks) as Mark[]).find(mark => words.includes(mark));
}

export function Cells({rows, colors, x = 0, y = 0}: {rows: string[]; colors: Record<string, string>; x?: number; y?: number}) {
	const palette: Record<string, string> = {w: "#ffffff", ...colors};
	return rows.flatMap((row, index) =>
		[...row.matchAll(/([^.])\1*/g)].map(run => (
			<rect
				key={`${run.index}-${index}`}
				x={x + run.index}
				y={y + index}
				width={run[0].length}
				height="1"
				fill={palette[run[1]]}
			/>
		))
	);
}

/** The still ghost with a pale body: the status of the agent, not the agent itself. Mixed, not see-through: that is dark on the dark theme. */
export function FaintMark({mark}: {mark: Mark}) {
	const {k, ...body} = marks[mark];
	const colors = {k, ...Object.fromEntries(Object.entries(body).map(([cell, color]) => [cell, `color-mix(in srgb, ${color} 45%, #ffffff)`]))};
	return <Cells rows={small} colors={colors} />;
}

/** 16 is the ghost alone and still; 32 is its portrait, which blinks and hops twice when it appears. */
export function AgentMark({mark, size = 16}: {mark: Mark; size?: 16 | 32}) {
	if (size === 16) {
		return (
			<svg
				width="16"
				height="16"
				viewBox="0 0 16 16"
				shapeRendering="crispEdges"
				aria-hidden="true"
			>
				<Cells rows={small} colors={marks[mark]} />
			</svg>
		);
	}
	const delay = {"--delay": `${Object.keys(marks).indexOf(mark) * 300}ms`} as CSSProperties;
	return (
		<svg
			className={styles.portrait}
			style={delay}
			width="32"
			height="32"
			viewBox="0 0 32 32"
			shapeRendering="crispEdges"
			aria-hidden="true"
		>
			{backdrop.map((width, y) => (
				<rect key={y} x={16 - width / 2} y={y} width={width} height="1" fill={marks[mark].d} />
			))}
			<rect x="11" y="28" width="10" height="1" fill={marks[mark].s} />
			<g className={styles.figure}>
				<Cells rows={ghost} colors={marks[mark]} y={4} />
				<g className={styles.open}>
					<Cells rows={open} colors={marks[mark]} x={9} y={12} />
				</g>
				<g className={styles.closed}>
					<Cells rows={closed} colors={marks[mark]} x={9} y={14} />
				</g>
			</g>
		</svg>
	);
}
