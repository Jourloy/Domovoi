/** Colours of the page ground, in the order of a day. `night` and `deep` are dark and turn the text around them light. */
export type AtmosphereSky =
	| "ground"
	| "day"
	| "noon"
	| "sunset"
	| "dusk"
	| "night"
	| "deep"
	| "dawn"
	| "mint";

export type AtmosphereDropTone = "sheet" | "yellow" | "pink" | "green" | "blue" | "lilac" | "ink";

/**
 * A section of `AtmosphereMerge`: the ground reaches this colour at the height `at` (0 top, 1 bottom) and runs into the
 * colour of the next section. Spread it on the section. No "use client" here: a Server Component can call it.
 */
export function atmosphereSkyProps(sky: AtmosphereSky, at?: number) {
	return {"data-a00-sky": sky, "data-a00-sky-at": at ?? (sky === "night" ? 0.15 : 0.5)} as const;
}

/** The box whose drops may run together: `reach` is the distance in px at which two edges start to pull at each other. */
export function atmosphereDropGroupProps(reach = 40) {
	return {"data-a00-drops": reach} as const;
}

/**
 * One drop: a real button, link, article or `details` whose surface is liquid. `held` follows the pointer without lag
 * (a drop that is being dragged by `transform`); `rigid` follows its box exactly (a drop moved by a CSS animation).
 */
export function atmosphereDropProps(tone: AtmosphereDropTone = "sheet", move?: "held" | "rigid") {
	return {"data-a00-drop": tone, "data-a00-drop-move": move} as const;
}
