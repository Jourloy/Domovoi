/*
 * No "use client": a wrapper without hooks. `AtmosphereStatusScreen` is a Server Component whose client parts (the loop of the
 * word, the morph, the exit) do the work, so the wrapper adds only the slot, the pending tone and a Russian name.
 */
import type {ReactNode} from "react";
import {
	AtmosphereStatusScreen,
	type AtmosphereStatusScreenProps,
} from "../../components/AtmosphereStatusScreen";
import {uiText} from "../../locale";

export type LoadingScreenProps = Omit<AtmosphereStatusScreenProps, "tone" | "title"> & {
	/** Names the screen for assistive technology (visually hidden): the word on the screen is decoration. Default «Загрузка». No trailing dot. */
	title?: ReactNode;
};

/**
 * The loading state of a whole screen, before the interface of the product exists (access check, redirect): a huge word
 * in the display face whose letters melt one by one into the name of the product and back. When loading is over, pass
 * `exiting`: the letters melt and are sucked into the menu of the page underneath (`exitTarget`, default
 * `[data-a00-nav-target]`, which `SidebarMenuButton` of `@jourloy/00/ui/sidebar` and the menus of the package carry), or the screen
 * fades out when there is no menu. The caller renders the page under the screen at the same moment and removes the screen in
 * `onExited`. A library extension: shadcn has no such component. It is `AtmosphereStatusScreen` in the pending tone, nothing
 * of the morph or the exit is copied.
 */
function LoadingScreen({title = uiText("Загрузка"), ...props}: LoadingScreenProps) {
	return <AtmosphereStatusScreen data-slot="loading-screen" {...props} tone="pending" title={title} />;
}

export {LoadingScreen};
