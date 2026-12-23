import type {ReactNode} from "react";
import {cn} from "../../utils";
import styles from "./stat-figure.module.css";

export type StatFigureProps = {
	value: string;
	caption: string;
	delta?: ReactNode;
	note?: ReactNode;
	sparkline?: ReactNode;
	voice?: "marker" | "display";
	tilt?: boolean;
	align?: "left" | "center" | "right";
	tone?: "ink" | "paper";
	className?: string;
};

export function StatFigure({
	value,
	caption,
	delta,
	note,
	sparkline,
	voice = "marker",
	tilt = false,
	align = "left",
	tone = "ink",
	className,
}: StatFigureProps) {
	const alignClassName =
		align === "center" ? styles.alignCenter : align === "right" ? styles.alignRight : styles.alignLeft;

	return (
		<figure
			className={cn(
				styles.root,
				voice === "marker" ? styles.voiceMarker : styles.voiceDisplay,
				tilt && styles.tilt,
				alignClassName,
				tone === "paper" ? styles.tonePaper : styles.toneInk,
				className
			)}
		>
			<span className={styles.value}>{value}</span>
			<figcaption className={styles.caption}>{caption}</figcaption>
			{delta ? <span className={styles.delta}>{delta}</span> : null}
			{note ? <span className={styles.note}>{note}</span> : null}
			{sparkline ? <span className={styles.sparkline}>{sparkline}</span> : null}
		</figure>
	);
}
