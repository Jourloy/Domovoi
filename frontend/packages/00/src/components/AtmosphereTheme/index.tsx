"use client";
import {useState, type CSSProperties, type HTMLAttributes} from "react";
import {PortalContainerContext} from "../../portal-context";
import {cn} from "../../utils";
import {AtmosphereMotionRuntime} from "../AtmosphereMotionRuntime";
import styles from "./atmosphere-theme.module.css";

export type AtmosphereStyle = CSSProperties & {
	[token: `--a00-${string}`]: string | number | undefined;
};

export type AtmosphereThemeProps = HTMLAttributes<HTMLDivElement> & {
	style?: AtmosphereStyle;
	/**
	 * Default material of cards in this subtree. `paper` sets `data-a00-card-material="paper"` on the
	 * root and every `outlined` card (explicit or default) renders as paper. `outlined` is the default
	 * and renders no attribute, so it never cancels a product default set higher up (for example on `<html>`).
	 */
	cardMaterial?: "outlined" | "paper";
};

/**
 * Scoped Design 00 tokens. Does not change the host's global theme or font variables.
 *
 * The root element is also published through context: the portaled layers of `@jourloy/00/ui` render into it,
 * so a popover or dialog opened anywhere inside sees the same `--a00-*` overrides as the page.
 *
 * It also mounts the motion runtime of the document (`AtmosphereMotionRuntime`, 00.md section 20.11), shared by every theme on the page.
 */
export function AtmosphereTheme({
	cardMaterial = "outlined",
	className,
	children,
	...props
}: AtmosphereThemeProps) {
	const [root, setRoot] = useState<HTMLDivElement | null>(null);
	return (
		<PortalContainerContext.Provider value={root}>
			<div
				data-a00-card-material={cardMaterial === "paper" ? "paper" : undefined}
				{...props}
				ref={setRoot}
				className={cn(styles.root, className)}
			>
				{children}
				<AtmosphereMotionRuntime />
			</div>
		</PortalContainerContext.Provider>
	);
}
