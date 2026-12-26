import {Cells, marks, small} from "./agent-mark";
import styles from "./landing-soul.module.css";

export type Agent = keyof typeof marks;

/** An agent of the landing: the drawing of its mark, with eyes that look around (landing-life.tsx) and feet that walk. */
export function Soul({mark, size = 32, walk = false}: {mark: Agent; size?: number; walk?: boolean}) {
	const colors = marks[mark];
	return (
		<svg
			className={styles.soul}
			data-soul=""
			data-walk={walk || undefined}
			width={size}
			height={size}
			viewBox="0 0 16 16"
			shapeRendering="crispEdges"
			aria-hidden="true"
		>
			<Cells rows={small.slice(0, 14)} colors={{...colors, k: "#ffffff"}} />
			<rect className={styles.foot} x="2" y="14" width="3" height="1" fill={colors.b} />
			<rect className={styles.foot} x="11" y="14" width="3" height="1" fill={colors.b} />
			<g className={styles.eyes} data-eyes="" fill={colors.k}>
				<rect x="4" y="7" width="1" height="1" />
				<rect x="10" y="7" width="1" height="1" />
			</g>
			<path className={styles.lid} fill={colors.b} d="M4 6h2v3H4zM10 6h2v3h-2z" />
		</svg>
	);
}
