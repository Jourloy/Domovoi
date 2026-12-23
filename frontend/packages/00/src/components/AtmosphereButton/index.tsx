import Link from "next/link";
import type {ComponentPropsWithRef, ComponentType, ReactNode} from "react";
import {cn} from "../../utils";
import {ArrowRightIcon} from "../../ui-icons";
import styles from "./atmosphere-button.module.css";

export type AtmosphereActionStyleProps = {
	variant?: "primary" | "secondary" | "text";
	size?: "md" | "lg";
	shape?: "rounded" | "pill";
	arrow?: boolean;
	trailing?: ReactNode;
	className?: string;
	children: ReactNode;
};
export type AtmosphereButtonProps = ComponentPropsWithRef<"button"> &
	AtmosphereActionStyleProps & {
		loading?: boolean;
		loadingLabel?: ReactNode;
	};
export type AtmosphereLinkProps = ComponentPropsWithRef<"a"> & {href: string};
export type AtmosphereLinkComponent = ComponentType<AtmosphereLinkProps>;
export type AtmosphereActionLinkProps = AtmosphereLinkProps &
	AtmosphereActionStyleProps & {linkComponent?: AtmosphereLinkComponent};

function actionClass(variant: string, size: string, className?: string, shape?: string) {
	return cn(
		styles.root,
		styles[variant],
		size === "lg" && styles.large,
		shape === "rounded" && styles.rounded,
		className
	);
}
function ActionContent({
	children,
	arrow,
	trailing,
	loading = false,
}: Pick<AtmosphereActionStyleProps, "children" | "arrow" | "trailing"> & {loading?: boolean}) {
	return (
		<>
			<span className={styles.label}>{children}</span>
			{loading ? (
				<span className={styles.spinner} aria-hidden="true" />
			) : trailing ? (
				<span className={styles.icon} aria-hidden="true">
					{trailing}
				</span>
			) : arrow ? (
				<span className={styles.arrow} aria-hidden="true">
					<ArrowRightIcon size={20} />
				</span>
			) : null}
		</>
	);
}

export function AtmosphereButton({
	variant = "primary",
	size = "md",
	shape = "rounded",
	arrow,
	trailing,
	loading = false,
	loadingLabel,
	disabled,
	type = "button",
	className,
	children,
	...props
}: AtmosphereButtonProps) {
	return (
		<button
			{...props}
			type={type}
			disabled={disabled || loading}
			aria-busy={loading || props["aria-busy"]}
			className={actionClass(variant, size, className, shape)}
		>
			<ActionContent arrow={arrow} trailing={trailing} loading={loading}>
				{loading && loadingLabel ? loadingLabel : children}
			</ActionContent>
		</button>
	);
}

/** Navigation uses a link; disabled and pending states belong to AtmosphereButton. */
export function AtmosphereLink({
	variant = "primary",
	size = "md",
	shape = "rounded",
	arrow,
	trailing,
	linkComponent: LinkComponent = Link,
	className,
	children,
	target,
	rel,
	...props
}: AtmosphereActionLinkProps) {
	return (
		<LinkComponent
			{...props}
			target={target}
			rel={rel ?? (target === "_blank" ? "noopener noreferrer" : undefined)}
			className={actionClass(variant, size, className, shape)}
		>
			<ActionContent arrow={arrow} trailing={trailing}>
				{children}
			</ActionContent>
		</LinkComponent>
	);
}
