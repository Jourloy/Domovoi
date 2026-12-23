import themeStyles from "./components/AtmosphereTheme/atmosphere-theme.module.css";
import {cn} from "./utils";

/**
 * Props that turn any element into an ink surface (00.md section 20): the class that declares the inverted token
 * map for the subtree, and `data-a00-surface="ink"`, the hook other components use to adapt inside it. Spread
 * them on the element and merge your own class through the argument:
 *
 * ```tsx
 * <div {...atmosphereInkSurfaceProps("my-block")}>…</div>
 * ```
 *
 * `AtmospherePanel tone="ink"` uses exactly this. The file has no "use client": a Server Component can call it.
 */
export function atmosphereInkSurfaceProps(className?: string): {
	className: string;
	"data-a00-surface": "ink";
} {
	return {className: cn(themeStyles.inkScope, className), "data-a00-surface": "ink"};
}
