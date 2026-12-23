/** One cell of the drawing is a whole number of pixels: the art shows only at 16, 32, 48, 64 ... px (00.md 9.1). */
export const ICON_GRID = 16;

/** The extra room the slot keeps around the art (it was 8 px for the old holographic icons; layouts depend on it). */
export const ICON_SLOT_PADDING = 8;

export type AtmosphereIconGeometry = {
	/** The side of the drawing in px: `size` snapped down to a multiple of 16, at least 16. */
	art: number;
	/** The side of the slot in px: `size` + 8 (never smaller than the art). */
	slot: number;
	/** The offset of the art inside the slot in px, a whole number, so cells stay on the pixel grid. */
	offset: number;
};

/** Snaps a size down to the nearest multiple of 16 (minimum 16). */
export function snapIconSize(size: number): number {
	return Math.max(ICON_GRID, Math.floor(size / ICON_GRID) * ICON_GRID);
}

/**
 * Sizes for an explicit `size` prop; `undefined` for no size (or one that is not a finite positive number), where the
 * stylesheet gives the responsive default: art 48 px and slot 56 px, art 32 px and slot 44 px up to 640 px of width.
 */
export function iconGeometry(size: number | undefined): AtmosphereIconGeometry | undefined {
	if (size === undefined || !Number.isFinite(size) || size <= 0) return undefined;
	const whole = Math.floor(size);
	const art = snapIconSize(whole);
	const slot = Math.max(whole + ICON_SLOT_PADDING, art);
	return {art, slot, offset: Math.floor((slot - art) / 2)};
}

/**
 * The declarations of the <svg> that fix where the art stands and how large it is. atmosphere-icon.module.css (`.art`) holds them
 * too, and the component also writes them inline: a rule of a host that is not in a layer (`.chart svg { display: block; width: 100%;
 * height: auto; overflow: visible }`) beats a rule in @layer, and the art would grow and show the other frames of the strip beside it,
 * but it does not beat the `style` attribute. The values are the variables of the root, so one place sets the size. The test of the
 * generator (test:icons) keeps this object and the `.art` rule in step.
 */
export const ART_STYLE = {
	display: "block",
	position: "absolute",
	top: "var(--a00-icon-inset)",
	left: "var(--a00-icon-inset)",
	width: "var(--a00-icon-art)",
	height: "var(--a00-icon-art)",
	maxWidth: "none",
	margin: 0,
	overflow: "hidden",
	clipPath: "inset(0)",
} as const;
