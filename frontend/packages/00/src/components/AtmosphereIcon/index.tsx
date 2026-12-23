import type {CSSProperties, HTMLAttributes} from "react";
import {cn} from "../../utils";
import type {AtmosphereIconName} from "./catalog";
import {ART_STYLE, iconGeometry} from "./geometry";
import {pixelIconData, type PixelLayer, type PixelSlot} from "./pixel-icons.generated";
import tracks from "./pixel-icons.generated.module.css";
import styles from "./atmosphere-icon.module.css";

export {atmosphereIconCatalog} from "./catalog";
export type {AtmosphereIconDefinition, AtmosphereIconName} from "./catalog";

/**
 * When the icon moves:
 * - `auto` (default): on its first display the icon plays its cycle once or twice (5 s at most in all) and then stands on the first
 *   frame. Inside a menu (`nav`, `role="menu"`, the rows of the Sidebar and of the frame navigation) it does not play at all and
 *   behaves like `hover`. In either place it loops while the nearest link or button is hovered (fine pointer), has keyboard focus, is
 *   the current page or is `data-active`.
 * - `always`: loops all the time, for the icon of a state while the state lasts. The product needs its global pause (00.md 20.11).
 * - `hover`: stands on the first frame and loops while the nearest link or button is hovered, focused, current or `data-active`.
 * - `never`: stands still.
 * Reduced motion and the global pause of 00 hold every mode on the first frame, and so does an ancestor with `data-a00-icons="still"`
 * (the sticker slot of a scene and the artwork slot of a hero set it). The values below `never` are the old modes of the holographic
 * icon: they still compile, as `never` (`static`), `auto` (`enter`) or `always` (`float`, `enter-float`).
 */
export type AtmosphereIconMotion =
	| "auto"
	| "always"
	| "hover"
	| "never"
	/** @deprecated Use `never`. */
	| "static"
	/** @deprecated The icon has no entrance any more; it plays its cycle on the first display like `auto`. */
	| "enter"
	/** @deprecated The icon does not float any more; it loops like `always`. */
	| "float"
	/** @deprecated The icon has no entrance or float any more; it loops like `always`. */
	| "enter-float";

type ResolvedMotion = "auto" | "always" | "hover" | "never";

/**
 * The mode the CSS knows for a value of `motion`. A switch, not a lookup in an object: a caller without types may pass "constructor" or
 * "toString", and a lookup would hand a function to `data-motion`. Anything unknown is the default, `auto`.
 */
function resolveMotion(motion: AtmosphereIconMotion): ResolvedMotion {
	switch (motion) {
		case "auto":
		case "enter":
			return "auto";
		case "always":
		case "float":
		case "enter-float":
			return "always";
		case "hover":
			return "hover";
		case "never":
		case "static":
			return "never";
		default:
			return "auto";
	}
}

export type AtmosphereIconProps = Omit<
	HTMLAttributes<HTMLSpanElement>,
	"children" | "role" | "aria-label" | "aria-hidden"
> & {
	name: AtmosphereIconName;
	/** Omit beside visible text. Supply a localized label for a meaningful image. */
	label?: string;
	/**
	 * Artwork size in px, snapped down to a multiple of 16 (minimum 16): 16, 32, 48, 64 ... The slot is `size` + 8 px, the art is centred
	 * in it on whole pixels. Default: art 48 px in a 56 px slot, art 32 px in a 44 px slot up to 640 px of width.
	 */
	size?: number;
	/** When the icon moves, see `AtmosphereIconMotion`. Default: `auto`. */
	motion?: AtmosphereIconMotion;
	/**
	 * A one-time offset in ms before the first run of the cycle, to stagger several icons: the later runs keep the phase shift, so
	 * neighbours go on out of step. It does not repeat with each run. Keep it to a few hundred ms: the movement of an `auto` icon is
	 * 5 s at most, and the offset comes before it. It delays only a run that starts by itself (the autoplay of `auto`, the loop of
	 * `always`, the play-in of an open section); the answer to hover and keyboard focus is never delayed. Ignored by `hover` and
	 * `never`. Default: 0.
	 */
	motionDelay?: number;
	/** @deprecated The icon is no sticker any more: there is no peel. Accepted and ignored. */
	peel?: boolean;
};

const SLOT_ORDER: readonly PixelSlot[] = ["line", "bright", "muted", "faint"];

function paths(layer: PixelLayer | undefined) {
	return SLOT_ORDER.map(slot => {
		const d = layer?.[slot];
		return d ? <path key={slot} className={styles[slot]} d={d} /> : null;
	});
}

/**
 * Shared pixel-art object icons (00.md 9.1-9.2): a 16 × 16 drawing, one paint (the ink of the surface), frame-by-frame motion with CSS
 * steps. Inline SVG, no image files, no script: it renders on the server and moves by CSS only. Use SVG for arrows, close, status
 * and other controls.
 */
export function AtmosphereIcon({
	name,
	label,
	size,
	motion = "auto",
	motionDelay = 0,
	// eslint-disable-next-line @typescript-eslint/no-unused-vars -- deprecated, accepted so that old call sites compile
	peel,
	className,
	style,
	...props
}: AtmosphereIconProps) {
	const data = pixelIconData[name];
	const mode = resolveMotion(motion);
	const geometry = iconGeometry(size);
	const accessibleLabel = label?.trim() || undefined;
	const delay =
		mode === "hover" || mode === "never" || !Number.isFinite(motionDelay)
			? 0
			: Math.max(0, motionDelay);
	const iconStyle = {
		...(geometry
			? {
					"--a00-icon-size": `${geometry.art}px`,
					"--a00-icon-slot-size": `${geometry.slot}px`,
					"--a00-icon-offset": `${geometry.offset}px`,
				}
			: {}),
		...(delay > 0 ? {"--a00-icon-delay": `${delay}ms`} : {}),
		...style,
	} as CSSProperties;

	return (
		<span
			{...props}
			className={cn(styles.root, className)}
			style={iconStyle}
			data-atmosphere-icon={name}
			data-motion={mode}
			role={accessibleLabel ? "img" : undefined}
			aria-label={accessibleLabel}
			aria-hidden={accessibleLabel ? undefined : true}
		>
			<svg
				className={styles.art}
				style={ART_STYLE}
				viewBox="0 0 16 16"
				shapeRendering="crispEdges"
				focusable="false"
				aria-hidden="true"
			>
				{paths(data.base)}
				{data.strip ? (
					<>
						{data.still ? <g className={styles.still}>{paths(data.still)}</g> : null}
						<g className={cn(styles.strip, tracks.track)}>{paths(data.strip)}</g>
					</>
				) : null}
			</svg>
		</span>
	);
}
