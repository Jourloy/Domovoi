/*
 * No "use client": a wrapper without state. `AtmosphereHero` is a Server Component whose client parts (the entrance, the
 * words, the scenario scene) do the work, and `useId` is allowed in a Server Component, so the wrapper adds only the slot
 * and a generated heading id.
 */
import {useId} from "react";
import {
	AtmosphereHero,
	type AtmosphereHeroLayout,
	type AtmosphereHeroProps,
} from "../../components/AtmosphereHero";
import type {
	AtmosphereScenario,
	AtmosphereScenarioExchangeCard,
	AtmosphereScenarioMessage,
	AtmosphereScenarioReadyCard,
	AtmosphereScenarioResult,
	AtmosphereScenarioResultCard,
	AtmosphereScenarioSceneProps,
} from "../../components/AtmosphereScenarioScene";

/** `center`, `split` or `record`: the composition archetypes of 00.md §8. */
export type HeroLayout = AtmosphereHeroLayout;

export type HeroProps = Omit<AtmosphereHeroProps, "titleId"> & {
	/**
	 * Id of the heading; the section is named by it (`aria-labelledby`). `AtmosphereHero` requires it, here it is generated
	 * (`useId`) when omitted. Pass it when a skip link or a test needs a stable anchor.
	 */
	titleId?: string;
};

/** Data of the built-in scenario scene of the `center` archetype (`scenarioScene`), with its parts. */
export type HeroScenarioSceneProps = AtmosphereScenarioSceneProps;
export type HeroScenario = AtmosphereScenario;
export type HeroScenarioMessage = AtmosphereScenarioMessage;
export type HeroScenarioResult = AtmosphereScenarioResult;
export type HeroScenarioReadyCard = AtmosphereScenarioReadyCard;
export type HeroScenarioExchangeCard = AtmosphereScenarioExchangeCard;
export type HeroScenarioResultCard = AtmosphereScenarioResultCard;

/**
 * The first screen of a page: one heading, an explanation, actions and a scene of the real product, in one of three
 * archetypes (`center`, `split`, `record`) over a neutral light. A library extension: shadcn has no such component. It is
 * `AtmosphereHero` with the slot `data-slot="hero"` and an optional `titleId`; the composition, the light and the motion
 * are not copied, so a fix to `AtmosphereHero` reaches every `Hero`. Every prop of `AtmosphereHero` passes through, and
 * `className` is merged by it (the consumer's class comes last and wins over the layer `components`).
 */
function Hero({titleId, ...props}: HeroProps) {
	const generatedId = useId();
	return (
		<AtmosphereHero data-slot="hero" {...props} titleId={titleId ?? `hero-title-${generatedId}`} />
	);
}

export {Hero};
