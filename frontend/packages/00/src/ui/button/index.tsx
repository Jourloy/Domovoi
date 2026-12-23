/*
 * No "use client" here on purpose. Base UI's own Button is a client component, so this wrapper may stay a plain
 * module, and `buttonVariants` stays callable from Server Components (landing pages put it on <a> and <Link>).
 * A "use client" entry would turn every export, helpers included, into a client reference.
 */
import {Button as ButtonPrimitive} from "@base-ui/react/button";
import {mergeClassName} from "../_internal";
import {cn} from "../../utils";
import styles from "./button.module.css";

export type ButtonVariant = "default" | "outline" | "secondary" | "ghost" | "destructive" | "link";
export type ButtonSize = "default" | "xs" | "sm" | "lg" | "icon" | "icon-xs" | "icon-sm" | "icon-lg";
export type ButtonShape = "rounded" | "pill";

/** Same shape as shadcn's `VariantProps<typeof buttonVariants>`: all props accept `null` to mean the default. */
export type ButtonVariantProps = {
	variant?: ButtonVariant | null;
	size?: ButtonSize | null;
	/**
	 * Extension of the library: `rounded` (default, `--a00-radius-control`) or `pill`. Since the "Окна" edition (2026-10-26) the core is square and
	 * `pill` renders square as well; the prop stays so that existing calls keep compiling. The `link` variant has no box and keeps its own shape.
	 */
	shape?: ButtonShape | null;
};

const variantClass: Record<ButtonVariant, string | undefined> = {
	default: styles.default,
	outline: styles.outline,
	secondary: styles.secondary,
	ghost: styles.ghost,
	destructive: styles.destructive,
	link: styles.link,
};
const sizeClass: Record<ButtonSize, string | undefined> = {
	default: styles.sizeDefault,
	xs: styles.sizeXs,
	sm: styles.sizeSm,
	lg: styles.sizeLg,
	icon: styles.sizeIcon,
	"icon-xs": styles.sizeIconXs,
	"icon-sm": styles.sizeIconSm,
	"icon-lg": styles.sizeIconLg,
};

/**
 * Class names of a button, for elements that must look like one but are not `<button>`, in the first place links:
 * `<a href="/pricing" className={buttonVariants({variant: "outline"})}>`.
 * A link stays an `<a>` (navigation is a link, an action is a button: 00.md section 10.1).
 */
export function buttonVariants({
	variant,
	size,
	shape,
	className,
}: ButtonVariantProps & {className?: string} = {}) {
	return cn(styles.root, variantClass[variant ?? "default"], sizeClass[size ?? "default"], shape === "pill" && styles.pill, className);
}

export type ButtonProps = ButtonPrimitive.Props &
	ButtonVariantProps & {
		/**
		 * Opt-in (00.md 20.11, a fine pointer): the button drifts up to 6 px toward the cursor within about 80 px and
		 * springs back. It sets `data-a00-magnetic`; the one shared pointer listener of the motion runtime does the rest, and the
		 * button moves by `transform` only (its hover lift uses `translate`, so they add up). Use it for the one main action of a section.
		 */
		magnetic?: boolean;
	};

function Button({className, variant, size, shape, magnetic, ...props}: ButtonProps) {
	return (
		<ButtonPrimitive
			data-slot="button"
			data-a00-magnetic={magnetic ? "" : undefined}
			data-shape={shape === "pill" ? "pill" : undefined}
			className={mergeClassName(buttonVariants({variant, size, shape}), className)}
			{...props}
		/>
	);
}

export {Button};
