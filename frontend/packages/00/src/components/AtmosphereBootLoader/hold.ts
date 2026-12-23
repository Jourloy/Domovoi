/**
 * The hold on the entrance of the first screen while the boot window covers it.
 *
 * The entrance of the hero starts with the first paint, which is under the cover, so an inline script (`AtmosphereBootScript`) writes
 * `data-a00-boot-hold="boot"` on `<html>` before the first paint, and the stylesheet that goes with it keeps every animation inside the held
 * block on its first frame. The loader lifts the hold when the cover starts to fade, so the title, the paragraph and the actions come in as the
 * page appears and are not played unseen. The script lifts the hold by itself after `ATMOSPHERE_BOOT_HOLD_MS`, whatever the page does, so a page
 * whose scripts do not run can never stay held. Nothing is held under reduced motion and under the global pause (no loader there).
 */

/** The name of the attribute on `<html>` while the first screen is held. */
export const ATMOSPHERE_BOOT_HOLD_ATTRIBUTE = "data-a00-boot-hold";

/** How long the hold can last at most, ms: the cover fades by then in any case (`boot-loader.module.css`). */
export const ATMOSPHERE_BOOT_HOLD_MS = 2600;

/** The block whose animations are held, by default: the hero of the page. */
export const ATMOSPHERE_BOOT_HOLD_SELECTOR = '[data-slot="hero"]';

/**
 * The stylesheet of the hold, as a string for a `<style>` in the document: every animation inside `selector` waits on its first frame while the
 * attribute is on `<html>`. It is not a CSS module because the rule starts from `<html>` and has no class of its own.
 */
export function atmosphereBootHoldCss(selector: string = ATMOSPHERE_BOOT_HOLD_SELECTOR): string {
	const base = `html[${ATMOSPHERE_BOOT_HOLD_ATTRIBUTE}]:not([data-a00-motion="paused"]) ${selector}`;
	return `@media (prefers-reduced-motion:no-preference){${[`${base} *`, `${base} *::before`, `${base} *::after`].join(",")}{animation-play-state:paused!important}}`;
}

/**
 * The inline script of the hold: it runs before the first paint. When the page may move (no reduced motion, no pause) it writes the attribute
 * and takes it off after `ATMOSPHERE_BOOT_HOLD_MS`. Every read is in try/catch.
 */
export function atmosphereBootHoldScript(): string {
	return `(function(){try{var html=document.documentElement;if(html.getAttribute("data-a00-motion")!=="paused"&&!(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)){html.setAttribute(${JSON.stringify(ATMOSPHERE_BOOT_HOLD_ATTRIBUTE)},"boot");setTimeout(function(){if(html.getAttribute(${JSON.stringify(ATMOSPHERE_BOOT_HOLD_ATTRIBUTE)})==="boot")html.removeAttribute(${JSON.stringify(ATMOSPHERE_BOOT_HOLD_ATTRIBUTE)})},${ATMOSPHERE_BOOT_HOLD_MS})}}catch(e){}})();`;
}
