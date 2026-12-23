import type {ComponentPropsWithRef, HTMLAttributes, ReactNode} from "react";
import {AtmosphereReveal} from "../AtmosphereReveal";
import {StepRoute} from "./step-route";
import {cn} from "../../utils";
import {AtmosphereButton, type AtmosphereButtonProps} from "../AtmosphereButton";
import base from "../../atmosphere-base.module.css";
import styles from "./composition.module.css";
export type AtmosphereUtilityMastheadProps = HTMLAttributes<HTMLElement> & {
	brand: ReactNode;
	meta?: ReactNode;
	utility?: ReactNode;
};
export function AtmosphereUtilityMasthead({
	brand,
	meta,
	utility,
	className,
	...props
}: AtmosphereUtilityMastheadProps) {
	return (
		<header {...props} className={cn(base.base, styles.masthead, className)}>
			<div className={styles.brand}>{brand}</div>
			{meta && <div className={styles.meta}>{meta}</div>}
			{utility && <div className={styles.utility}>{utility}</div>}
		</header>
	);
}
export type AtmosphereArtworkProps = HTMLAttributes<HTMLDivElement> & {label?: string};
export function AtmosphereArtwork({label, className, ...props}: AtmosphereArtworkProps) {
	return (
		<div
			{...props}
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
			className={cn(base.base, styles.artwork, className)}
		/>
	);
}
export type AtmosphereActionTileProps = AtmosphereButtonProps & {icon?: ReactNode; detail?: ReactNode};
export function AtmosphereActionTile({
	icon,
	detail,
	children,
	className,
	variant = "secondary",
	...props
}: AtmosphereActionTileProps) {
	return (
		<AtmosphereButton {...props} variant={variant} className={cn(styles.tile, className)}>
			<span className={styles.tileContent}>
				{icon && <span aria-hidden="true">{icon}</span>}
				<span>{children}</span>
				{detail && <span className={styles.detail}>{detail}</span>}
			</span>
		</AtmosphereButton>
	);
}
export type AtmosphereIconButtonProps = Omit<ComponentPropsWithRef<"button">, "children"> & {
	label: string;
	children: ReactNode;
	selected?: boolean;
};
export function AtmosphereIconButton({
	label,
	selected,
	className,
	type = "button",
	children,
	...props
}: AtmosphereIconButtonProps) {
	return (
		<button
			{...props}
			type={type}
			aria-label={label}
			aria-pressed={selected}
			className={cn(base.base, styles.iconButton, className)}
		>
			<span aria-hidden="true">{children}</span>
		</button>
	);
}
export type AtmosphereStep = {id: string; label: ReactNode; icon?: ReactNode; description?: ReactNode};
export type AtmosphereStepTrackProps = HTMLAttributes<HTMLOListElement> & {
	steps: readonly AtmosphereStep[];
	currentId: string;
	motion?: boolean;
};
export function AtmosphereStepTrack({
	steps,
	currentId,
	motion = false,
	className,
	...props
}: AtmosphereStepTrackProps) {
	return (
		<ol
			{...props}
			className={cn(base.base, styles.steps, motion && styles.animatedSteps, className)}
		>
			{steps.map((step, index) => (
				<li key={step.id} aria-current={currentId === step.id ? "step" : undefined}>
					<AtmosphereReveal
						effect="card"
						delay={500 + index * 480}
						disabled={!motion}
						className={styles.stepContent}
					>
						{step.icon ? (
							<span aria-hidden="true">{step.icon}</span>
						) : (
							<span className={styles.number}>{index + 1}</span>
						)}
						<strong>{step.label}</strong>
						{step.description && <span className={styles.detail}>{step.description}</span>}
					</AtmosphereReveal>
				</li>
			))}
			{motion && steps.length > 1 && (
				<li className={styles.routeItem} aria-hidden="true">
					<StepRoute count={steps.length} />
				</li>
			)}
		</ol>
	);
}
export type AtmosphereDotMatrixProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	pattern?: readonly boolean[];
	columns?: number;
};
const defaultPattern = Array.from({length: 48}, (_, i) =>
	[1, 5, 9, 10, 15, 18, 20, 28, 34, 38, 41, 46].includes(i)
);
/** Decorative only. The stable pattern never claims to measure product data. */
export function AtmosphereDotMatrix({
	pattern = defaultPattern,
	columns = 8,
	className,
	style,
	...props
}: AtmosphereDotMatrixProps) {
	return (
		<div
			{...props}
			aria-hidden="true"
			className={cn(styles.matrix, className)}
			style={{
				...style,
				gridTemplateColumns: `repeat(${Number.isFinite(columns) ? Math.max(1, Math.floor(columns)) : 8}, 8px)`,
			}}
		>
			{pattern.map((filled, i) => (
				<span key={i} data-filled={filled} />
			))}
		</div>
	);
}
