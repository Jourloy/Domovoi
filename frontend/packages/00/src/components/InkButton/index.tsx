import Link from "next/link";
import type {
	ButtonHTMLAttributes,
	HTMLAttributeAnchorTarget,
	MouseEventHandler,
	ReactNode,
} from "react";
import {cn} from "../../utils";
import type {SidebarLinkComponent} from "../sidebar-navigation";
import styles from "./ink-button.module.css";

export type InkButtonProps = {
	variant?: "primary" | "secondary" | "text";
	size?: "md" | "lg";
	shape?: "banner" | "rough";
	underlay?: boolean;
	tone?: "ink" | "paper";
	href?: string;
	type?: ButtonHTMLAttributes<HTMLButtonElement>["type"];
	onClick?: MouseEventHandler<HTMLButtonElement>;
	icon?: ReactNode;
	disabled?: boolean;
	className?: string;
	linkComponent?: SidebarLinkComponent;
	target?: HTMLAttributeAnchorTarget;
	rel?: string;
	"aria-label"?: string;
	children: ReactNode;
};

export function InkButton({
	variant = "primary",
	size = "md",
	shape = "banner",
	underlay = false,
	tone = "ink",
	href,
	type = "button",
	onClick,
	icon,
	disabled = false,
	className,
	linkComponent: LinkComponent = Link,
	target,
	rel,
	"aria-label": ariaLabel,
	children,
}: InkButtonProps) {
	const controlClassName = cn(
		styles.control,
		variant === "primary" ? styles.primary : variant === "secondary" ? styles.secondary : styles.text,
		styles[`size${size.toUpperCase()}`],
		variant === "primary" ? (shape === "rough" ? styles.shapeRough : styles.shapeBanner) : undefined,
		tone === "paper" ? styles.tonePaper : styles.toneInk,
		disabled && styles.disabled
	);

	const content = (
		<>
			<span className={styles.label}>{children}</span>
			{icon ? (
				<span className={styles.icon} aria-hidden={true}>
					{icon}
				</span>
			) : null}
		</>
	);

	const control =
		href !== undefined ? (
			<LinkComponent
				href={href}
				className={controlClassName}
				target={target}
				rel={rel}
				aria-label={ariaLabel}
				aria-disabled={disabled ? true : undefined}
				tabIndex={disabled ? -1 : undefined}
			>
				{content}
			</LinkComponent>
		) : (
			<button
				type={type}
				className={controlClassName}
				onClick={onClick}
				disabled={disabled}
				aria-label={ariaLabel}
			>
				{content}
			</button>
		);

	return (
		<span className={cn(styles.root, underlay && variant === "primary" && styles.withUnderlay, className)}>
			{underlay && variant === "primary" ? (
				<span className={cn(styles.underlay, shape === "rough" && styles.underlayRough)} aria-hidden={true} />
			) : null}
			{control}
		</span>
	);
}
