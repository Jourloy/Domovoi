/**
 * The canvas pass that `AtmosphereDotArt` and `AtmosphereGlyphField` share: a text, a path or an image is drawn once on a
 * canvas, then the pixels under a cell are averaged into a coverage from 0 to 1. The dot art turns the coverage into the
 * radius of a circle, the glyph field into a character of a ramp. Browser only (canvas, `document.fonts`, `Image`);
 * the module has no "use client" because it declares functions and runs nothing on import.
 */

export type SamplingSource =
	| {type: "text"; text: string; fontFamily?: string; fontWeight?: number}
	/** `width` and `height` are the coordinates of the path; with them the path is scaled to fit, without them it is drawn as is. */
	| {type: "path"; d: string; width?: number; height?: number}
	| {type: "image"; src: string};

export type DrawSourceOptions = {
	/** Free margin around a text, in canvas px. The dot art keeps the dot radius free; the glyph field a small gutter. */
	inset: number;
	/** The family of a text that names none. */
	family: string;
	/** The weight of a text that names none. */
	weight: number;
	/** Checked after every await: the effect that started the pass may be gone. */
	cancelled: () => boolean;
	/** The loading image, so the caller can detach its handlers when it cancels. */
	onImage?: (image: HTMLImageElement) => void;
};

/**
 * Draws `input` in black on a transparent canvas context of `w` by `h` px and resolves `true`; resolves `false` when
 * `cancelled()` turned true while it waited for a font or an image. Rejects when an image cannot be loaded.
 */
export async function drawSource(
	ctx: CanvasRenderingContext2D,
	input: SamplingSource,
	w: number,
	h: number,
	options: DrawSourceOptions
): Promise<boolean> {
	const {inset, family, weight, cancelled, onImage} = options;
	ctx.fillStyle = "black";
	if (input.type === "text") {
		const fontFamily = input.fontFamily || family;
		const fontWeight = input.fontWeight ?? weight;
		await document.fonts.load(`${fontWeight} ${h}px ${fontFamily}`, input.text);
		if (cancelled()) return false;
		ctx.font = `${fontWeight} ${h}px ${fontFamily}`;
		const measure = ctx.measureText(input.text);
		const textWidth = Math.max(1, measure.actualBoundingBoxLeft + measure.actualBoundingBoxRight);
		const textHeight = Math.max(1, measure.actualBoundingBoxAscent + measure.actualBoundingBoxDescent);
		const scale = Math.max(0.01, Math.min((w - 2 * inset) / textWidth, (h - 2 * inset) / textHeight));
		ctx.translate((w - textWidth * scale) / 2, (h - textHeight * scale) / 2);
		ctx.scale(scale, scale);
		ctx.fillText(input.text, measure.actualBoundingBoxLeft, measure.actualBoundingBoxAscent);
	} else if (input.type === "path") {
		if (input.width && input.height && input.width > 0 && input.height > 0) {
			const scale = Math.min((w - 2 * inset) / input.width, (h - 2 * inset) / input.height);
			ctx.translate((w - input.width * scale) / 2, (h - input.height * scale) / 2);
			ctx.scale(scale, scale);
		}
		ctx.fill(new Path2D(input.d));
	} else {
		const image = new Image();
		onImage?.(image);
		image.crossOrigin = "anonymous";
		await new Promise<void>((resolve, reject) => {
			image.onload = () => resolve();
			image.onerror = () => reject(new Error("Image unavailable"));
			image.src = input.src;
		});
		if (cancelled()) return false;
		const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight);
		const iw = image.naturalWidth * scale;
		const ih = image.naturalHeight * scale;
		ctx.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
	}
	return true;
}

/**
 * The mean ink of the pixels in the window `[left, right) x [top, bottom)` (clamped to the `w` by `h` canvas), 0 to 1.
 * `alpha` counts the silhouette; `luminance` makes dark pixels count more and white ones vanish. Averaging a whole cell,
 * not one pixel, makes a contour change the weight of a mark instead of slicing it.
 */
export function cellCoverage(
	pixels: Uint8ClampedArray,
	stride: number,
	w: number,
	h: number,
	left: number,
	right: number,
	top: number,
	bottom: number,
	sampling: "alpha" | "luminance"
): number {
	let ink = 0;
	let count = 0;
	for (let y = Math.max(0, Math.floor(top)); y < Math.min(h, bottom); y++) {
		for (let x = Math.max(0, Math.floor(left)); x < Math.min(w, right); x++) {
			const offset = (y * stride + x) * 4;
			const alpha = pixels[offset + 3]! / 255;
			const darkness =
				sampling === "alpha"
					? 1
					: 1 -
						(0.2126 * pixels[offset]! + 0.7152 * pixels[offset + 1]! + 0.0722 * pixels[offset + 2]!) / 255;
			ink += alpha * darkness;
			count++;
		}
	}
	return count ? ink / count : 0;
}
