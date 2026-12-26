/**
 * What a figure of the cast is made of: `paper` is a window with an outline, `foil` is the chosen and the main thing, `ink` is an
 * action, a terminal or the winner, `hole` is a cut in a coloured figure through which the ground shows.
 */
export type AtmosphereCastMaterial = "paper" | "foil" | "ink" | "hole";

export type AtmosphereCastOptions = {
	/** Figures of one group grow together where they touch. Without it the figure stands alone. */
	group?: string;
	/** The figure keeps its identity when the props move to another element of the page, so it glides there. */
	name?: string;
	/** Corner radius in px, 24 by default. The steps of the edge are 4 px. */
	radius?: number;
	/**
	 * How figures of a group meet. By default two sides at an angle get a fillet. `sticky` pulls at a neighbour from every side,
	 * `straight` adds nothing: cells and rows side by side. The first figure of the group does not decide, each one does.
	 */
	join?: "sticky" | "straight";
	/** Without an outline and a shadow: a figure that lies inside another one. */
	plain?: boolean;
	/** Follows its element at once: a figure that is dragged or moved by a script. */
	rigid?: boolean;
	/** How far the material has poured in, 0 to 1. Below 1 the text keeps the colours of paper. */
	share?: number;
	/** Where the material pours from, in shares of the element, when nothing was pressed. The middle of the left edge by default. */
	from?: readonly [x: number, y: number];
	/** The material that pours in from the pointer while it is over the figure or the focus is in it. */
	hover?: AtmosphereCastMaterial;
};

/**
 * One figure of `AtmosphereCast`: a real button, link, article or table row whose surface is painted by the engine. Without a
 * material the element is not a figure (`atmosphereCastProps(chosen && "foil")`). No "use client" here: a Server Component can
 * call it. How far the figure reaches out of its element, usually under its neighbour, is the CSS property `--cast-reach`.
 */
export function atmosphereCastProps(material: AtmosphereCastMaterial | false | null | undefined, options: AtmosphereCastOptions = {}) {
	if (!material) return {};
	const {group, name, radius, join, plain, rigid, share, from, hover} = options;
	return {
		"data-a00-cast": material,
		"data-a00-cast-group": group,
		"data-a00-cast-name": name,
		"data-a00-cast-radius": radius,
		"data-a00-cast-mode": [join, plain && "plain", rigid && "rigid"].filter(Boolean).join(" ") || undefined,
		"data-a00-cast-share": share === undefined || share >= 1 ? undefined : share,
		"data-a00-cast-from": from?.join(" "),
		"data-a00-cast-hover": hover,
	} as const;
}
