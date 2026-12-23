import foilStyles from "./holo-foil.module.css";

/**
 * The class of the one holographic foil (00.md section 20.10): `AtmosphereCard`, `Card` and `BentoCard` add it to a card with
 * `tone="holo"` next to `data-tone="holo"`, and the foil, its hover and its motion are written once, in `holo-foil.module.css`.
 * The file has no "use client": a Server Component can import it.
 */
export const holoFoilClass: string = foilStyles.foil!;
