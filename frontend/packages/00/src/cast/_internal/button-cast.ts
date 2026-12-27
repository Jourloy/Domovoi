import {atmosphereCastProps} from "../../components/AtmosphereCast";
import type {ButtonProps} from "../../ui/button";

/** The main action is coloured, the others are paper that takes the colour under the pointer. Ghosts, links and icons stay flat. */
export function buttonCast({variant, size, disabled}: Pick<ButtonProps, "variant" | "size" | "disabled"> = {}) {
	if (size?.startsWith("icon") || size === "xs" || variant === "ghost" || variant === "link") return {};
	const material = variant === "destructive" ? "ink" : variant === "outline" || variant === "secondary" ? "paper" : "foil";
	return {
		...atmosphereCastProps(material, {radius: size === "sm" ? 8 : 12, hover: material === "paper" && !disabled ? "foil" : undefined}),
		// Its measures are in cast.module.css of AtmosphereCast. Not by the slot: a button that opens a menu has the slot of its trigger.
		"data-a00-cast-button": size === "sm" ? "sm" : "default",
	};
}
