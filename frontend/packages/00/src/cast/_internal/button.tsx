"use client";

import {createContext, use} from "react";
import {Button as Plain, type ButtonProps} from "../../ui/button";
import {buttonCast} from "./button-cast";

/** Inside a coloured section: colour on colour cannot be told apart, so the main action there is ink. */
export const OnFoil = createContext(false);

/** The button of 00 as a figure of the page (00.md section 20.17). */
export function Button(props: ButtonProps) {
	const cast = buttonCast(props);
	return <Plain {...cast} {...(use(OnFoil) && "data-a00-cast" in cast && cast["data-a00-cast"] === "foil" ? {"data-a00-cast": "ink"} : {})} {...props} />;
}
