import type {HTMLAttributes, ReactNode} from "react";
import {cn} from "../../utils";
import {AtmosphereNumeral} from "../AtmosphereNumeral";
import styles from "./scroll-steps.module.css";

export type AtmosphereScrollStep = {
	/** A stable key for the step; the title is used when it is a string. */
	id?: string;
	/** The number of the step as it is printed (`"01"`). Default: the position, padded to two digits. */
	index?: string;
	title: ReactNode;
	description?: ReactNode;
};

export type AtmosphereScrollStepsProps = Omit<HTMLAttributes<HTMLOListElement>, "children"> & {
	/** The steps in their real order. */
	steps: readonly AtmosphereScrollStep[];
	/** The element of a step's title: `h3` (default), `h4`, or `p` when the section already has its headings. */
	headingAs?: "h3" | "h4" | "p";
	classNames?: Partial<Record<"step" | "index" | "body" | "title" | "description", string>>;
};

const pad = (position: number) => String(position).padStart(2, "0");

/**
 * Ordered steps that follow the scroll (00.md section 20.11): the step that crosses the middle of the viewport is
 * at full strength, the others recede (opacity .62, which keeps the text above 4.5:1 on paper and on ink), and a thin line
 * along the steps fills as the middle of the viewport moves down the list. The index numerals are `AtmosphereNumeral`
 * (large) and are set in ink here, so the active step reads in ink and the others dim with it.
 *
 * It is CSS only: view timelines of the steps and of the list, on the compositor, where scroll-driven animations are
 * supported. Under reduced motion and in a browser that does not support them it is a plain static list with
 * no line and no dimming. A real `<ol>` of `<li>` (the numbers are decoration: `aria-hidden`).
 */
export function AtmosphereScrollSteps({
	steps,
	headingAs = "h3",
	classNames = {},
	className,
	...props
}: AtmosphereScrollStepsProps) {
	const Title = headingAs;
	return (
		<ol {...props} role="list" data-slot="scroll-steps" className={cn(styles.root, className)}>
			{steps.map((step, position) => (
				<li
					key={step.id ?? (typeof step.title === "string" ? step.title : position)}
					data-slot="scroll-step"
					className={cn(styles.step, classNames.step)}
				>
					<AtmosphereNumeral
						tone="index"
						value={step.index ?? pad(position + 1)}
						aria-hidden="true"
						className={cn(styles.index, classNames.index)}
					/>
					<div className={cn(styles.body, classNames.body)}>
						<Title className={cn(styles.title, classNames.title)}>{step.title}</Title>
						{step.description != null ? (
							<div className={cn(styles.description, classNames.description)}>{step.description}</div>
						) : null}
					</div>
				</li>
			))}
		</ol>
	);
}
