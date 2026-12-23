"use client";

import {Fragment, type HTMLAttributes} from "react";
import {isAtmosphereMotionPaused} from "../../motion-gate";
import {cn} from "../../utils";
import type {AtmosphereStyle} from "../AtmosphereTheme";
import {AtmosphereReveal} from "../AtmosphereReveal";
import styles from "./motion.module.css";

export type AtmosphereWordsProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
	children: string;
	delay?: number;
	stagger?: number;
	motion?: boolean;
	/** Opt-in: add the soft focus-in (blur and a slight scale) to the word entrance. Default: off. */
	blur?: boolean;
};
/** Keep real spaces and a single readable text flow; only visual word wrappers animate. */
export function AtmosphereWords({
	children,
	delay = 0,
	stagger = 130,
	motion = true,
	blur = false,
	className,
	...props
}: AtmosphereWordsProps) {
	let word = 0;
	return (
		<AtmosphereReveal
			{...props}
			as="span"
			effect="none"
			disabled={!motion}
			className={cn(styles.words, blur && styles.blur, className)}
		>
			{/* NBSP (U+00A0) and narrow NBSP (U+202F) keep their words in one animated unit. */}
			{children.split(/([^\S  ]+)/).map((part, i) =>
				/^[^\S  ]+$/.test(part) ? (
					<Fragment key={i}>{part}</Fragment>
				) : (
					<span
						key={i}
						className={styles.word}
						style={
							{
								"--word-delay": `${Math.max(0, delay) + word++ * Math.max(0, stagger)}ms`,
							} as AtmosphereStyle
						}
					>
						{part}
					</span>
				)
			)}
		</AtmosphereReveal>
	);
}

export type AtmosphereSceneProps = HTMLAttributes<HTMLElement> & {
	motion?: boolean;
	driftDelay?: number;
};
/** Stable hit area, independent entrance wrappers, and a slow shared perspective drift. */
export function AtmosphereScene({
	motion = true,
	driftDelay = 0,
	className,
	style,
	children,
	onPointerMove,
	onPointerLeave,
	...props
}: AtmosphereSceneProps) {
	return (
		<AtmosphereReveal
			{...props}
			effect="none"
			disabled={!motion}
			data-motion={motion}
			className={cn(styles.scene, className)}
			style={{...style, "--drift-delay": `${Math.max(0, driftDelay)}ms`} as AtmosphereStyle}
			onPointerMove={event => {
				onPointerMove?.(event);
				if (
					!motion ||
					isAtmosphereMotionPaused(event.currentTarget) ||
					event.pointerType === "touch" ||
					!matchMedia(
						"(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)"
					).matches
				)
					return;
				const rect = event.currentTarget.getBoundingClientRect();
				event.currentTarget.style.setProperty(
					"--scene-x",
					`${((event.clientY - rect.top) / rect.height - 0.5) * -4}deg`
				);
				event.currentTarget.style.setProperty(
					"--scene-y",
					`${((event.clientX - rect.left) / rect.width - 0.5) * 6}deg`
				);
			}}
			onPointerLeave={event => {
				onPointerLeave?.(event);
				event.currentTarget.style.setProperty("--scene-x", "0deg");
				event.currentTarget.style.setProperty("--scene-y", "0deg");
			}}
		>
			<div className={styles.scenePlane}>{children}</div>
		</AtmosphereReveal>
	);
}

export type AtmosphereMotionPathProps = HTMLAttributes<HTMLDivElement> & {
	paths: readonly string[];
	viewBox: string;
	delay?: number;
	stagger?: number;
	duration?: number;
	motion?: boolean;
};
/** Decorative SVG strokes. The application supplies the path geometry and adjacent meaning. */
export function AtmosphereMotionPath({
	paths,
	viewBox,
	delay = 0,
	stagger = 480,
	duration = 1100,
	motion = true,
	className,
	...props
}: AtmosphereMotionPathProps) {
	return (
		<AtmosphereReveal
			{...props}
			effect="none"
			disabled={!motion}
			className={cn(styles.route, className)}
			aria-hidden="true"
		>
			<svg viewBox={viewBox} fill="none" preserveAspectRatio="none">
				{paths.map((d, i) => (
					<path
						key={i}
						d={d}
						pathLength="1"
						style={
							{
								"--path-delay": `${Math.max(0, delay) + i * Math.max(0, stagger)}ms`,
								"--path-duration": `${Math.max(0, duration)}ms`,
							} as AtmosphereStyle
						}
					/>
				))}
			</svg>
		</AtmosphereReveal>
	);
}
