"use client";

import {useEffect, useRef, useState, type SVGProps} from "react";
import {dotGrid, type Dot} from "../../dot-grid";
import {cellCoverage, drawSource} from "../../source-sampling";
import {cn} from "../../utils";
import styles from "./dot-art.module.css";

export type AtmosphereDotArtSource =
	| {type: "text"; text: string; fontFamily?: string; fontWeight?: number}
	| {type: "path"; d: string}
	| {type: "image"; src: string};

export type AtmosphereDotArtProps = Omit<
	SVGProps<SVGSVGElement>,
	"children" | "width" | "height" | "viewBox"
> & {
	source: AtmosphereDotArtSource;
	/** Drawing coordinates, also used by path sources. */
	width?: number;
	height?: number;
	spacing?: number;
	radius?: number;
	/** Alpha follows the silhouette; luminance makes dark areas denser. */
	sampling?: "alpha" | "luminance";
	/** Omit for decoration; pass a localized description for meaningful artwork. */
	label?: string;
};

/** Samples the source once, then renders individual SVG circles, without a mask. */
export function AtmosphereDotArt({
	source,
	width = 320,
	height = 200,
	spacing = 8,
	radius = 3,
	sampling = source.type === "image" ? "luminance" : "alpha",
	label,
	className,
	...props
}: AtmosphereDotArtProps) {
	const w = Number.isFinite(width) ? Math.max(1, Math.min(1024, width)) : 320;
	const h = Number.isFinite(height) ? Math.max(1, Math.min(1024, height)) : 200;
	const step = Number.isFinite(spacing) ? Math.max(4, w / 128, h / 128, spacing) : 8;
	const r = Number.isFinite(radius) ? Math.max(0.1, Math.min(step / 2, radius)) : step * 0.375;
	const ref = useRef<SVGSVGElement>(null);
	const sourceKey = JSON.stringify(source);
	const key = JSON.stringify([sourceKey, w, h, step, r, sampling]);
	const [result, setResult] = useState<{key: string; dots: Dot[]; failed?: boolean} | null>(null);
	useEffect(() => {
		let cancelled = false;
		let image: HTMLImageElement | undefined;
		const paint = async () => {
			const input = JSON.parse(sourceKey) as AtmosphereDotArtSource;
			const canvas = document.createElement("canvas");
			canvas.width = Math.ceil(w);
			canvas.height = Math.ceil(h);
			const ctx = canvas.getContext("2d", {willReadFrequently: true});
			if (!ctx) throw new Error("Canvas unavailable");
			// The canvas pass is shared with AtmosphereGlyphField (src/source-sampling.ts).
			const drawn = await drawSource(ctx, input, w, h, {
				inset: r,
				family: getComputedStyle(ref.current!).fontFamily,
				weight: 900,
				cancelled: () => cancelled,
				onImage: loading => {
					image = loading;
				},
			});
			if (!drawn) return;
			const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
			const dots = dotGrid(w, h, step, r).flatMap(dot => {
				// Average a cell, so contour coverage changes circle size instead of slicing it.
				const coverage = cellCoverage(
					pixels,
					canvas.width,
					w,
					h,
					dot.x - step / 2,
					dot.x + step / 2,
					dot.y - step / 2,
					dot.y + step / 2,
					sampling
				);
				return coverage > 0.015 ? [{...dot, r: dot.r * Math.sqrt(coverage)}] : [];
			});
			if (!cancelled) setResult({key, dots});
		};
		void paint().catch(() => {
			if (!cancelled) setResult({key, dots: [], failed: true});
		});
		return () => {
			cancelled = true;
			if (image) {
				image.onload = null;
				image.onerror = null;
			}
		};
	}, [sourceKey, key, w, h, step, r, sampling]);
	const ready = result?.key === key && !result.failed;
	return (
		<svg
			{...props}
			ref={ref}
			className={cn(styles.root, className)}
			width={w}
			height={h}
			viewBox={`0 0 ${w} ${h}`}
			fill="currentColor"
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
			data-dot-art={ready ? "ready" : result?.key === key && result.failed ? "fallback" : "source"}
		>
			{ready ? (
				result.dots.map((dot, i) => <circle key={i} cx={dot.x} cy={dot.y} r={dot.r} />)
			) : source.type === "text" ? (
				<text
					x={w / 2}
					y={h / 2}
					textAnchor="middle"
					dominantBaseline="central"
					fontSize={h * 0.72}
					fontWeight={source.fontWeight ?? 900}
					fontFamily={source.fontFamily}
					textLength={source.text.length > 1 ? w * 0.9 : undefined}
					lengthAdjust="spacingAndGlyphs"
				>
					{source.text}
				</text>
			) : source.type === "path" ? (
				<path d={source.d} />
			) : (
				<image href={source.src} width={w} height={h} preserveAspectRatio="xMidYMid meet" />
			)}
		</svg>
	);
}
