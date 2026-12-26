"use client";

import {createContext, use} from "react";
import {Button as Plain, type ButtonProps} from "@jourloy/00/ui/button";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";

export * from "@jourloy/00/ui/button";

/** The main action is coloured, the others are paper that takes the colour under the pointer. Ghosts, links and icons stay flat. */
export function buttonCast({variant, size, disabled}: Pick<ButtonProps, "variant" | "size" | "disabled"> = {}) {
	if (size?.startsWith("icon") || size === "xs" || variant === "ghost" || variant === "link") return {};
	const material = variant === "destructive" ? "ink" : variant === "outline" || variant === "secondary" ? "paper" : "foil";
	return {
		...atmosphereCastProps(material, {radius: size === "sm" ? 8 : 12, hover: material === "paper" && !disabled ? "foil" : undefined}),
		// For the measures in globals.css: a button that opens a menu or a dialog has the slot of its trigger.
		"data-cast-button": size === "sm" ? "sm" : "default",
	};
}

/** Inside a coloured section: colour on colour cannot be told apart, so the main action there is ink. */
export const OnFoil = createContext(false);

/** The button of 00 as a figure of the page (00.md §20.17). */
export function Button(props: ButtonProps) {
	const cast = buttonCast(props);
	return <Plain {...cast} {...(use(OnFoil) && "data-a00-cast" in cast && cast["data-a00-cast"] === "foil" ? {"data-a00-cast": "ink"} : {})} {...props} />;
}
