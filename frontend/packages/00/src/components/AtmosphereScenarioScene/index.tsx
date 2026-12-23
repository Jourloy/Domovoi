"use client";

import {useId, useState, type HTMLAttributes, type ReactNode} from "react";
import {cn} from "../../utils";
import {CheckIcon} from "../../ui-icons";
import {AtmosphereCard} from "../AtmosphereCard";
import {AtmosphereHighlight} from "../AtmosphereHighlight";
import {AtmosphereIcon, type AtmosphereIconName} from "../AtmosphereIcon";
import {AtmosphereScene} from "../AtmosphereMotion";
import {AtmosphereReveal} from "../AtmosphereReveal";
import styles from "./scenario-scene.module.css";

/** One line of the conversation: who wrote it and what. All strings come from the application. */
export type AtmosphereScenarioMessage = {
	author: ReactNode;
	text: ReactNode;
	/** Avatar glyph: a letter or a small UI icon. Default: the first letter of a string author. */
	avatar?: ReactNode;
	/** Small label after the name, for example the role of an assistant. */
	tag?: ReactNode;
};

export type AtmosphereScenarioResult = {
	title: ReactNode;
	text: ReactNode;
	/** One line under the text; the underline mark is drawn with the product signature. */
	note?: ReactNode;
};

export type AtmosphereScenario = {
	/** Name on the switcher button. */
	label: string;
	/** UI icon of the switcher button. The application passes its own, 16 px. Hidden on phones. */
	icon?: ReactNode;
	/** Pixel object icon of the result card (16 × 16 art: 48 px, 32 px on a phone). */
	art?: AtmosphereIconName;
	/** The line that starts the scenario (a viewer, a customer, a user). */
	message: AtmosphereScenarioMessage;
	/** The answer of the product; it carries the product signature. */
	reply: AtmosphereScenarioMessage;
	result: AtmosphereScenarioResult;
};

/** Left card: what is prepared before the scenario. */
export type AtmosphereScenarioReadyCard = {
	caption?: ReactNode;
	title: ReactNode;
	/** Pixel object icon above the list (16 × 16 art: 48 px, 32 px on a phone). */
	art?: AtmosphereIconName;
	/** Checklist rows: short inline content. */
	items: readonly ReactNode[];
	note?: ReactNode;
};

/** Center card: the conversation. */
export type AtmosphereScenarioExchangeCard = {
	caption?: ReactNode;
	title: ReactNode;
	/** The line before the scenario, shown in every scenario. */
	lead?: AtmosphereScenarioMessage;
	footer?: ReactNode;
};

/** Right card: the frame around the result of the selected scenario. */
export type AtmosphereScenarioResultCard = {
	caption?: ReactNode;
	title: ReactNode;
};

export type AtmosphereScenarioSceneProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	scenarios: readonly AtmosphereScenario[];
	ready: AtmosphereScenarioReadyCard;
	exchange: AtmosphereScenarioExchangeCard;
	result: AtmosphereScenarioResultCard;
	/** Accessible name of the switcher group. */
	pickerLabel: string;
	/** Caption under the scene, for example that the example is illustrative. */
	footnote?: ReactNode;
	/** Index of the scenario shown on the server and at first render. Default: 0. */
	defaultScenario?: number;
	/** Entrance, drift and the exchange animation. Default: true. */
	motion?: boolean;
	classNames?: Partial<
		Record<"picker" | "scene" | "readyCard" | "exchangeCard" | "resultCard" | "footnote", string>
	>;
};

function Message({
	person,
	variant,
}: {
	person: AtmosphereScenarioMessage;
	variant: "lead" | "author" | "reply";
}) {
	const avatar =
		person.avatar ??
		(typeof person.author === "string" ? Array.from(person.author)[0]?.toUpperCase() : undefined);
	return (
		<div className={cn(styles.message, variant === "reply" && styles.reply)}>
			<span
				className={cn(
					styles.avatar,
					variant === "author" && styles.avatarAlt,
					variant === "reply" && styles.avatarReply
				)}
				aria-hidden="true"
			>
				{avatar}
			</span>
			<div>
				<strong>
					{person.author}
					{person.tag != null ? (
						<>
							{" "}
							<span>{person.tag}</span>
						</>
					) : null}
				</strong>
				<p>{person.text}</p>
			</div>
		</div>
	);
}

/**
 * Default scene of the centered hero: a switcher of scenarios and three tilted cards
 * (preparation, exchange, result) built from application data.
 */
export function AtmosphereScenarioScene({
	scenarios,
	ready,
	exchange,
	result,
	pickerLabel,
	footnote,
	defaultScenario = 0,
	motion = true,
	classNames = {},
	className,
	id,
	...props
}: AtmosphereScenarioSceneProps) {
	const [selected, setSelected] = useState(() =>
		Math.min(Math.max(0, Math.trunc(defaultScenario) || 0), Math.max(0, scenarios.length - 1))
	);
	const generatedId = useId();
	const resultId = `${id ?? generatedId}-result`;
	const scenario = scenarios[selected] ?? scenarios[0];
	if (!scenario) return null;
	return (
		<div
			{...props}
			id={id}
			className={cn(styles.root, className)}
			data-scenario-scene=""
			data-scenario={selected}
			data-scenario-motion={motion}
		>
			<AtmosphereReveal delay={180} disabled={!motion}>
				<div
					className={cn(styles.picker, classNames.picker)}
					role="group"
					aria-label={pickerLabel}
				>
					{scenarios.map((item, index) => (
						<button
							key={index}
							type="button"
							aria-pressed={selected === index}
							aria-controls={resultId}
							onClick={() => setSelected(index)}
						>
							{item.icon != null ? (
								<span className={styles.pickerIcon} aria-hidden="true">
									{item.icon}
								</span>
							) : null}
							{item.label}
						</button>
					))}
				</div>
			</AtmosphereReveal>
			<AtmosphereScene driftDelay={3500} motion={motion}>
				<div className={cn(styles.scene, classNames.scene)}>
					<AtmosphereReveal
						effect="focus"
						delay={260}
						disabled={!motion}
						className={styles.readyReveal}
					>
						<AtmosphereCard
							tone="accent"
							pose="left"
							className={cn(styles.readyCard, classNames.readyCard)}
							caption={ready.caption}
							title={ready.title}
							headingAs="h2"
							classNames={{caption: styles.readyCaption}}
						>
							{ready.art ? (
								<div className={styles.readyIcon} aria-hidden="true">
									<AtmosphereIcon
										name={ready.art}
										motion={motion ? "auto" : "never"}
									/>
								</div>
							) : null}
							<ul className={styles.readyList} role="list">
								{ready.items.map((item, index) => (
									<li key={index}>
										<CheckIcon size={16} className={styles.check} />
										<span>{item}</span>
									</li>
								))}
							</ul>
							{ready.note != null ? <p className={styles.note}>{ready.note}</p> : null}
						</AtmosphereCard>
					</AtmosphereReveal>
					<AtmosphereReveal
						effect="card"
						delay={100}
						disabled={!motion}
						className={styles.exchangeReveal}
					>
						<AtmosphereCard
							tone="glass"
							pose="center"
							className={cn(styles.exchangeCard, classNames.exchangeCard)}
							caption={exchange.caption}
							title={exchange.title}
							headingAs="h2"
							footer={
								exchange.footer != null ? (
									<span className={styles.footer}>{exchange.footer}</span>
								) : undefined
							}
						>
							{exchange.lead ? <Message person={exchange.lead} variant="lead" /> : null}
							<div key={selected} className={styles.exchange} data-scenario-exchange="">
								<Message person={scenario.message} variant="author" />
								<Message person={scenario.reply} variant="reply" />
							</div>
						</AtmosphereCard>
					</AtmosphereReveal>
					<AtmosphereReveal
						effect="focus"
						delay={420}
						disabled={!motion}
						className={styles.resultReveal}
					>
						<AtmosphereCard
							tone="glass"
							pose="right"
							className={cn(styles.resultCard, classNames.resultCard)}
							caption={result.caption}
							title={result.title}
							headingAs="h2"
						>
							<div id={resultId} aria-live="polite" aria-atomic="true">
								<div
									key={selected}
									className={styles.resultContent}
									data-scenario-result=""
								>
									{scenario.art ? (
										<div className={styles.resultIcon} aria-hidden="true">
											<AtmosphereIcon
												name={scenario.art}
												motion={motion ? "auto" : "never"}
											/>
										</div>
									) : null}
									<h4>{scenario.result.title}</h4>
									<p>{scenario.result.text}</p>
									{scenario.result.note != null ? (
										<p className={styles.note}>
											<AtmosphereHighlight variant="underline">
												{scenario.result.note}
											</AtmosphereHighlight>
										</p>
									) : null}
								</div>
							</div>
						</AtmosphereCard>
					</AtmosphereReveal>
				</div>
			</AtmosphereScene>
			{footnote != null ? (
				<p className={cn(styles.footnote, classNames.footnote)}>{footnote}</p>
			) : null}
		</div>
	);
}
