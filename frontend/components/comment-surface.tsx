import type {ReactNode} from "react";
import {picked} from "@/components/cast/figures";
import type {Appearance} from "@/lib/appearance";
import styles from "./comment-surface.module.css";
import issue from "./issue.module.css";

/** A strip below the text, clear of links, attachments and editing controls. */
export function Landscape({theme}: Pick<Appearance, "theme">) {
	if (theme === "plain") return null;
	return (
		<svg className={styles.scene} viewBox="0 0 80 16" shapeRendering="crispEdges" aria-hidden="true" fill="currentColor">
			{theme === "stars" ? (
				<>
					<path opacity=".24" d="M0 16v-1h8v-1h5v-1h6v-1h7v1h6v1h14v-1h5v-1h5v-1h9v1h7v1h8v3Z" />
					<path d="M64 1h3v1h-2v2h-1v3h1v1h2v1h3V8h1v2h-2v1h-5v-1h-2V8h-1V4h1V2h2Z" />
					<path
						opacity=".55"
						d="M10 10h1v1h-1zm22-7h1v1h-1zm12 8h1v1h-1zm12-7h1v1h-1zm17 1h1v1h-1zM26 16v-1h13v-1h7v-1h8v1h9v-1h5v-1h4v-1h4v-1h4v6Z"
					/>
					<path
						className={styles.twinkle}
						d="M21 5h1v2h2v1h-2v2h-1V8h-2V7h2zm22-4h1v2h2v1h-2v2h-1V4h-2V3h2zm9 7h1v1h1v1h-1v1h-1v-1h-1V9h1zm24-7h1v1h1v1h-1v1h-1V3h-1V2h1z"
					/>
				</>
			) : theme === "waves" ? (
				<>
					<path opacity=".32" d="M2 16v-1h9v-1h4v-1h4v-1h5v1h4v1h6v-1h4v-1h3v-1h4v1h3v1h8v-1h5v-1h6v1h5v-1h4v-1h4v6Z" />
					<g className={styles.sail}>
						<path d="M61 1h1v8h-7V8h1V7h1V6h1V5h1V4h1V3h1zm-8 9h16v1h-1v1h-2v1H56v-1h-2v-1h-1Z" />
						<path opacity=".58" d="M63 3h1v2h1v1h1v2h1v1h-4Z" />
					</g>
					<path opacity=".72" d="M19 16v-1h10v-1h3v-1h3v1h4v1h9v-1h5v-1h4v1h3v1h8v-1h4v-1h3v-1h3v1h2v3Z" />
					<path d="M31 6h2v1h2V6h2v1h-2v1h-2V7h-2zm10-3h2v1h2V3h2v1h-2v1h-2V4h-2z" />
				</>
			) : (
				<>
					<path className={styles.sun} d="M55 2h6v1h2v2h1v2h1v5H51V7h1V5h1V3h2Z" />
					<path opacity=".42" d="M12 12h8v-1h4v-1h5V9h4V8h5V7h5v1h4v1h4v1h4v1h11v-1h6V9h8v7H12Z" />
					<path opacity=".8" d="M0 16v-1h10v-1h6v-1h6v-1h8v1h7v1h12v-1h7v-1h5v-1h5v-1h3V9h3V8h3V7h5v9Z" />
					<path opacity=".6" d="M22 5h5V4h2V3h5v1h2v1h5v1H22zm46-1h3V3h2V2h3v1h2v1h2v1H68Z" />
				</>
			)}
		</svg>
	);
}

export function CommentSurface({
	look,
	children,
	id,
	className = "",
	waiting,
}: {
	look: Appearance;
	children: ReactNode;
	id?: string;
	className?: string;
	/** The author waits for the viewer's answer. */
	waiting?: boolean;
}) {
	return (
		<div id={id} {...picked(waiting)} className={`${issue.comment} ${styles[look.theme] ?? ""} ${className}`} data-animated={look.animated}>
			{children}
			<Landscape theme={look.theme} />
		</div>
	);
}
