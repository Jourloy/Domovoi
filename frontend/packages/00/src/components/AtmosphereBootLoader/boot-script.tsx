import {atmosphereBootHoldCss, atmosphereBootHoldScript, ATMOSPHERE_BOOT_HOLD_SELECTOR} from "./hold";

export type AtmosphereBootScriptProps = {
	/** The block whose animations wait under the cover. Default: the hero, `[data-slot="hero"]`. */
	selector?: string;
};

/**
 * Put it in the `<head>` or at the top of the `<body>` of the page that shows `AtmosphereBootLoader`: the parser runs the script before it reaches
 * the page, so `<html>` carries `data-a00-boot-hold="boot"` from the first frame and the entrance of the first screen is not played under the
 * cover. `<html>` needs `suppressHydrationWarning` (the attribute is written before React sees the document). A Server Component.
 */
export function AtmosphereBootScript({selector = ATMOSPHERE_BOOT_HOLD_SELECTOR}: AtmosphereBootScriptProps) {
	return (
		<>
			<style dangerouslySetInnerHTML={{__html: atmosphereBootHoldCss(selector)}} />
			<script dangerouslySetInnerHTML={{__html: atmosphereBootHoldScript()}} />
		</>
	);
}
