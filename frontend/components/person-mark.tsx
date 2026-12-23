"use client";

import type {CSSProperties} from "react";
import {portraitSeed} from "@/lib/appearance";
import {doubled, headOf, lookOf, shoulders} from "@/lib/portraits";
import {backdrop, Cells, closed, open} from "./agent-mark";
import {useAppearance} from "./workspace";
import styles from "./agent-mark.module.css";

const eyes = ["ww....ww", "wk....kw"];
const smile = ["cc.....m..m.....cc", "........mm........"];

/** The shoulders end at the edge of the round backdrop. */
const bust = doubled(shoulders).map((row, y) => {
	const edge = 16 - backdrop[y] / 2;
	return ".".repeat(edge) + row.slice(edge, 32 - edge) + ".".repeat(edge);
});

/** A person next to the agents: 16 is the bust alone and still; 32 is a portrait, which blinks and nods like theirs. */
export function PersonMark({id, size = 16, preview}: {id: string; size?: 16 | 32; preview?: string}) {
	const saved = useAppearance(id);
	const avatar = preview ?? saved.avatar;
	if (avatar.startsWith("data:image/png;base64,")) {
		// eslint-disable-next-line @next/next/no-img-element -- the API already supplies a small inline PNG
		return <img src={avatar} alt="" width={size} height={size} />;
	}
	const look = lookOf(portraitSeed(id, avatar));
	const colors = look.colors;
	const head = headOf(look.hairstyle);
	if (size === 16) {
		return (
			<svg width="16" height="16" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
				<Cells rows={shoulders} colors={colors} />
				<Cells rows={head} colors={colors} />
				<Cells rows={eyes} colors={colors} x={4} y={7} />
			</svg>
		);
	}
	return (
		<svg
			className={styles.portrait}
			style={{"--delay": "0ms"} as CSSProperties}
			width="32"
			height="32"
			viewBox="0 0 32 32"
			shapeRendering="crispEdges"
			aria-hidden="true"
		>
			{backdrop.map((width, y) => (
				<rect key={y} x={16 - width / 2} y={y} width={width} height="1" fill={look.backdrop} />
			))}
			<Cells rows={bust} colors={colors} />
			<g className={styles.figure}>
				<Cells rows={doubled(head)} colors={colors} />
				<Cells rows={smile} colors={colors} x={7} y={18} />
				<g className={styles.open}>
					<Cells rows={open} colors={colors} x={9} y={13} />
				</g>
				<g className={styles.closed}>
					<Cells rows={closed} colors={{w: colors.k}} x={9} y={15} />
				</g>
			</g>
		</svg>
	);
}
