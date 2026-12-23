/**
 * Stacking levels of the layers `@jourloy/00/ui` draws in a portal (docs/design/00.md section 7.2).
 * The numbers are written once more in `shared.module.css` (classes layerModal, layerPopup, layerToast),
 * which is what components actually use: CSS Modules cannot read TypeScript. The showcase test
 * `tests/ui-catalog.spec.ts` compares the computed z-index of a live popup with `uiLayers.popup`, so
 * the two copies cannot drift unnoticed.
 */
export const uiLayers = {
	/** Backdrop and popup of dialog, alert dialog, sheet and drawer. */
	modal: 60,
	/** Anchored popups: popover, menus, select, combobox, tooltip, hover card, date picker. Above modals, so a select opened inside a dialog stays visible. */
	popup: 65,
	/** Toast viewport of `@jourloy/00/ui/toast`: above modal and popup layers. */
	toast: 70,
} as const;

/** Levels that already existed in the package, for reference when placing application chrome. */
export const a00Layers = {
	/** `SidebarMobileNav`. A sticky application header stays below this. */
	mobileNav: 45,
	/** `AtmosphereToastProvider` (the older, non-Base UI toast). */
	toast: 70,
	/** `AtmosphereStatusScreen` while it lies over the finished page. */
	statusScreen: 80,
} as const;
