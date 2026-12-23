import {Children, Fragment, isValidElement, type HTMLAttributes, type ReactNode} from "react";
import {cn} from "../../utils";
import {AtmosphereShell} from "../AtmosphereSection";
import {AtmosphereWords} from "../AtmosphereMotion";
import {AtmosphereReveal} from "../AtmosphereReveal";
import {AtmosphereScenarioScene, type AtmosphereScenarioSceneProps} from "../AtmosphereScenarioScene";
import styles from "./atmosphere-hero.module.css";

/**
 * `center` — text on the central axis, artwork behind, scene below (default).
 * `split` — text on the left, the product scene on the right; no artwork.
 * `record` — text on the left, a full-width artifact (record, table, report) below; no artwork.
 */
export type AtmosphereHeroLayout = "center" | "split" | "record";

export type AtmosphereHeroProps = Omit<HTMLAttributes<HTMLElement>, "title" | "children"> & {
	title: ReactNode;
	titleId: string;
	/** Plain heading text when the title also contains an interactive control. */
	titleLabel?: string;
	/** @deprecated Decorative overlines are not rendered. Use description for meaningful context. */
	eyebrow?: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	note?: ReactNode;
	/**
	 * Decorative drawing behind the text (`center` only). An `AtmosphereIcon` in it stands on its first frame: the slot sets
	 * `data-a00-icons="still"`, because a looping drawing in the background of the first screen would count against the cycle budget
	 * (00.md 20.11).
	 */
	artwork?: ReactNode;
	/**
	 * Decorative texture layer inside the backdrop (00.md section 20.7), above the ground fade and below the text: pass an
	 * `AtmosphereGlyphField`. It is `aria-hidden` with the backdrop. A hero with a texture takes neither `grid` nor `orbit`
	 * (the section has one decorative decision, 00.md section 7.3).
	 */
	texture?: ReactNode;
	/** Custom scene. Takes priority over `scenarioScene`. */
	scene?: ReactNode;
	/**
	 * Data for the built-in scenario scene of `center`: a switcher of scenarios and three cards.
	 * Rendered when no `scene` is passed; ignored by `split` and `record`.
	 */
	scenarioScene?: AtmosphereScenarioSceneProps;
	sceneLabel?: ReactNode;
	/** Composition archetype. Default: `center`. */
	layout?: AtmosphereHeroLayout;
	/** Opt-in backdrop grid (80 px cells, faded by a radial mask). Default: off. */
	grid?: boolean;
	/** Opt-in tilted orbit outline behind the text. Default: off. */
	orbit?: boolean;
	/** Opt-in blur in the word-by-word entrance of a string `title`. Default: off. */
	titleBlur?: boolean;
	/**
	 * Level of the one heading of the hero. Default `h1`. A hero that is not the top of its page (a copy inside a
	 * catalog example, a preview in a settings screen) passes `h2` or `h3`: the page keeps its own single `h1`.
	 */
	headingAs?: "h1" | "h2" | "h3";
	motion?: boolean;
	classNames?: Partial<
		Record<"shell" | "copy" | "title" | "description" | "actions" | "artwork" | "texture" | "scene", string>
	>;
};

/**
 * Delay of the first beat of the entrance, ms. The entrance of a hero starts with the first paint (`AtmosphereReveal`), so the
 * title, the largest text of the first screen and the usual element of the largest contentful paint, is the first thing that
 * comes in: no wait before it. The later beats keep their own delays, counted from the same moment: the lead 1000, the actions
 * 1400 and later, the note 1700, the label of the scene 1400.
 */
const TITLE_DELAY = 0;

function actionItems(actions: ReactNode): ReactNode[] {
	return Children.toArray(actions).flatMap(action =>
		isValidElement<{children?: ReactNode}>(action) && action.type === Fragment
			? actionItems(action.props.children)
			: [action]
	);
}

export function AtmosphereHero({
	title,
	titleId,
	titleLabel,
	eyebrow,
	description,
	actions,
	note,
	artwork,
	texture,
	scene,
	scenarioScene,
	sceneLabel,
	layout = "center",
	grid = false,
	orbit = false,
	titleBlur = false,
	headingAs: Heading = "h1",
	motion = true,
	classNames = {},
	className,
	...props
}: AtmosphereHeroProps) {
	// Retain source compatibility without rendering or forwarding a forbidden overline.
	void eyebrow;
	// Artwork belongs to the centered composition only.
	const showArtwork = layout === "center" && Boolean(artwork);
	// The scenario scene is the default scene of `center`; an explicit `scene` always wins.
	const builtIn = layout === "center" && !scene ? scenarioScene : undefined;
	const sceneContent = builtIn ? (
		<AtmosphereScenarioScene {...builtIn} motion={motion && builtIn.motion !== false} />
	) : (
		scene
	);
	return (
		<section
			{...props}
			className={cn(styles.root, className)}
			aria-labelledby={titleId}
			data-expression="expressive"
			data-layout={layout}
		>
			<AtmosphereReveal
				effect="atmosphere"
				disabled={!motion}
				className={cn(styles.backdrop, grid && styles.withGrid, motion && styles.animated)}
				aria-hidden="true"
			>
				<div className={cn(styles.aura, styles.rose)} />
				<div className={cn(styles.aura, styles.gold)} />
				{orbit ? <div className={styles.orbit} /> : null}
				{texture ? <div className={cn(styles.texture, classNames.texture)}>{texture}</div> : null}
				{showArtwork ? (
					<AtmosphereReveal
						effect="figure"
						delay={500}
						disabled={!motion}
						data-a00-icons="still"
						className={cn(styles.artwork, classNames.artwork)}
					>
						{artwork}
					</AtmosphereReveal>
				) : null}
			</AtmosphereReveal>
			<AtmosphereShell className={cn(styles.shell, classNames.shell)}>
				<div className={cn(styles.copy, classNames.copy)}>
					<AtmosphereReveal
						effect={typeof title === "string" ? "none" : "rise"}
						delay={TITLE_DELAY}
						disabled={!motion}
					>
						<Heading id={titleId} aria-label={titleLabel} className={cn(styles.title, classNames.title)}>
							{typeof title === "string" ? (
								<AtmosphereWords delay={TITLE_DELAY} motion={motion} blur={titleBlur}>
									{title}
								</AtmosphereWords>
							) : (
								title
							)}
						</Heading>
					</AtmosphereReveal>
					{description ? (
						<AtmosphereReveal delay={1000} disabled={!motion}>
							<p className={cn(styles.description, classNames.description)}>
								{description}
							</p>
						</AtmosphereReveal>
					) : null}
					{actions ? (
						<div className={cn(styles.actions, classNames.actions)}>
							{actionItems(actions).map((action, index) => (
								<AtmosphereReveal
									key={index}
									shimmer={index === 0}
									effect="button"
									delay={1400 + index * 120}
									disabled={!motion}
								>
									{action}
								</AtmosphereReveal>
							))}
						</div>
					) : null}
					{note ? (
						<AtmosphereReveal delay={1700} disabled={!motion}>
							<p className={styles.note}>{note}</p>
						</AtmosphereReveal>
					) : null}
				</div>
				{sceneContent ? (
					<div
						className={cn(styles.scene, builtIn && styles.sceneScenarios, classNames.scene)}
						data-scene={builtIn ? "scenarios" : undefined}
					>
						{sceneLabel ? (
							<AtmosphereReveal delay={1400} disabled={!motion}>
								<p className={styles.sceneLabel}>{sceneLabel}</p>
							</AtmosphereReveal>
						) : null}
						{sceneContent}
					</div>
				) : null}
			</AtmosphereShell>
		</section>
	);
}
