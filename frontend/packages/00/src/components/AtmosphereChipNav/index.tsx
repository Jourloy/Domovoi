import {cn} from "../../utils";
import styles from "./chip-nav.module.css";

export {
	AtmosphereChipNav,
	type AtmosphereChipNavClassNames,
	type AtmosphereChipNavItem,
	type AtmosphereChipNavLabels,
	type AtmosphereChipNavProps,
} from "./chip-nav";

/**
 * The class of a chip, for an element that `AtmosphereChipNav` does not render (its `trailing` slot): a dialog trigger, a switch.
 * `atmosphereChipClass({action: true})` is the inked chip with the shadow in the signature of the product. It is a plain function of a CSS
 * module, so a Server Component can call it.
 */
export function atmosphereChipClass({action = false, className}: {action?: boolean; className?: string} = {}) {
	return cn(styles.chip, styles.hit, action && styles.action, className);
}
