import type {AnalysisMode} from "@/lib/analyses";
import {labelGrids} from "@/lib/labels";
import {Cells, ghost, open} from "./agent-mark";
import styles from "./analysis-art.module.css";

const ink = "#262d78";
const blue = "var(--a00-signature)";
const light = "#9aa2e2";
const paper = "#fafaff";
const palette = {b: blue, 1: blue, 2: blue, 3: blue, c: light, w: paper, k: ink, "#": ink, "+": paper};

function Analyst({x}: {x: number}) {
	return (
		<g transform={`translate(${x} 15)`}>
			<path fill={light} d="M8 25h16v1H8zM11 26h10v1H11z" />
			<g className={styles.float}>
				<Cells rows={ghost} colors={palette} />
				<g className={styles.eyes}>
					<Cells rows={open} colors={palette} x={9} y={8} />
				</g>
			</g>
		</g>
	);
}

function Market() {
	return (
		<>
			<path fill={light} d="M12 13h45v28H12z" />
			<path fill={ink} d="M10 10h45v29H10z" />
			<path fill={paper} d="M11 16h43v22H11zM13 12h2v2h-2zM17 12h2v2h-2zM21 12h2v2h-2z" />
			<path fill={light} d="M15 20h35v1H15zM15 25h35v1H15zM15 30h35v1H15z" />
			{[6, 10, 8, 13, 16].map((height, i) => (
				<g key={height} className={styles.bar} style={{animationDelay: `${i * 120}ms`}}>
					<rect x={16 + 7 * i} y={35 - height} width={5} height={height} fill={blue} />
					<rect x={16 + 7 * i} y={35 - height} width={5} height={1} fill={ink} />
				</g>
			))}
			<path fill={ink} d="M14 35h37v1H14z" />
			<Analyst x={56} />
			<g className={styles.lens}>
				<path
					fill={ink}
					d="M50 16h10v1h2v2h2v2h1v10h-1v2h-1v1h2v2h2v2h2v2h-4v-2h-2v-2h-2v-1h-1v1H50v-1h-2v-2h-2v-2h-1V21h1v-2h2v-2h2z"
				/>
				<path fill={paper} d="M50 18h10v1h2v2h1v10h-1v2h-2v1H50v-1h-2v-2h-1V21h1v-2h2z" />
				<path fill={light} d="M50 20h5v1h-4v2h-2v-2h1z" />
				<path fill={blue} d="M49 28h3v3h-3zM53 25h3v6h-3zM57 21h3v10h-3z" />
			</g>
		</>
	);
}

function Idea() {
	return (
		<>
			<path
				fill={light}
				d="M26 17h12v-1h14v1H39v1H26zM30 32h12v2h15v1H41v-2H30zM66 15h16v14h-1V16H66z"
			/>
			<path fill={ink} d="M36 6h12v11H36zM72 26h15v12H72zM40 32h12v10H40z" />
			<path fill={paper} d="M37 7h10v9H37zM73 27h13v10H73zM41 33h10v8H41z" />
			<path
				fill={blue}
				d="M39 11h2v2h2v-2h1V9h2v3h-1v2h-2v1h-2v-1h-2zM75 29h9v2h-9zM75 33h6v2h-6zM43 35h6v1h-6zM43 38h4v1h-4z"
			/>
			<Analyst x={6} />
			<g className={styles.float}>
				<g transform="translate(45 5) scale(2)">
					<Cells rows={labelGrids.bulb} colors={palette} />
				</g>
				<path fill={blue} d="M56 17h2v2h2v2h2v-2h2v-2h2v3h-2v2h-2v4h-2v-4h-2v-2h-2z" />
				<path
					className={styles.shine}
					fill={blue}
					d="M60 1h2v4h-2zM76 10h2v2h-2v2h-2v-2h2zM75 19h4v2h-4zM44 20h4v2h-4z"
				/>
			</g>
		</>
	);
}

function Decision() {
	return (
		<>
			<Analyst x={5} />
			<path fill={ink} d="M58 9h3v28h-3zM51 36h17v2H51zM48 38h23v2H48zM39 12h41v2H39z" />
			<path fill={light} d="M60 17h1v18h-1zM50 40h23v1H50z" />
			<path fill={blue} d="M57 10h5v6h-5zM56 11h7v4h-7z" />
			<path fill={paper} d="M59 12h2v2h-2z" />
			{[42, 77].map((x, i) => (
				<g key={x} transform={`translate(${x} 14)`}>
					<path
						fill={ink}
						d="M-1 0h2v3h-2zM-3 3h2v4h-2zM1 3h2v4H1zM-5 7h2v4h-2zM3 7h2v4H3zM-7 11h2v3h-2zM5 11h2v3H5zM-9 14H9v3H7v2H5v1H-5v-1h-2v-2h-2z"
					/>
					<path fill={i ? blue : light} d="M-8 15H8v1H6v2H4v1h-8v-1h-2v-2h-2z" />
				</g>
			))}
		</>
	);
}

/** A 96 × 48 stage for the same pixel ghost used in agents' portraits. */
export function AnalysisArt({mode}: {mode: AnalysisMode}) {
	return (
		<span className={styles.canvas} aria-hidden="true">
			<svg viewBox="0 0 96 48" shapeRendering="crispEdges">
				<path
					fill={light}
					d="M4 40h6v1H4zM14 44h28v1H14zM53 42h10v1H53zM72 44h14v1H72zM88 40h5v1h-5z"
				/>
				{mode === "decision" ? <Decision /> : mode === "market" ? <Market /> : <Idea />}
				<path
					className={styles.shine}
					fill={blue}
					d="M6 20h1v2h2v1H7v2H6v-2H4v-1h2zM86 8h1v2h2v1h-2v2h-1v-2h-2v-1h2zM29 4h1v3h-1zM28 5h3v1h-3z"
				/>
			</svg>
		</span>
	);
}
