import type {HTMLAttributes, ReactNode} from "react";
import {cn} from "../../utils";
import {AtmosphereStatusExitFade} from "./atmosphere-status-exit";
import {AtmosphereStatusWord} from "./atmosphere-status-word";
import styles from "./atmosphere-status-screen.module.css";
import {uiText} from "../../locale";

export type AtmosphereStatusScreenTone = "pending" | "error";

export type AtmosphereStatusScreenProps = Omit<
	HTMLAttributes<HTMLDivElement>,
	"title" | "role" | "children"
> & {
	/** `pending`: a huge word melts letter by letter into the product name and back, the region is a polite status. `error`: a static title, the region is an alert. */
	tone?: AtmosphereStatusScreenTone;
	/** Names the screen for assistive technology (`pending`, visually hidden) or is its large static title (`error`). No trailing dot (00.md §5.4). */
	title: ReactNode;
	/** Short explanation under the word or the title, up to about 44 characters wide. */
	description?: ReactNode;
	/** The word set huge in the centre of the `pending` screen, in normal case; the screen sets it in capitals. */
	word?: string;
	/** Product name. The word melts into it, letter by letter, and back; without it every letter melts into itself (a soft shimmer). */
	name?: string;
	/** Buttons and links, one row. The first action is the main one. */
	actions?: ReactNode;
	/** Small line at the bottom of the group: wordmark, support link. */
	footer?: ReactNode;
	headingAs?: "h1" | "h2";
	/** Fill the viewport (`100dvh`). `false` fills the container instead, for use inside an app shell. */
	fullscreen?: boolean;
	/**
	 * The screen is leaving. The caller has already rendered the page underneath; the screen turns fixed
	 * and blind to the pointer, the text fades, and in `pending` the letters of the word melt into
	 * droplets and are sucked into the menu as thin strands of liquid. The ground stays opaque over the page
	 * (the liquid never crosses its content) but is cut open around the menu at once, and fades out once the
	 * last strand is in. Without a visible target (or under reduced motion) the screen only fades, in
	 * 250 ms. `error` fades the same way.
	 */
	exiting?: boolean;
	/** Selector of the elements the letters are sucked into; the visible ones count, in document order. Default `[data-a00-nav-target]`. */
	exitTarget?: string;
	/** Called once when the exit is over, the latest 2 s after `exiting` turned true. The caller removes the screen here. */
	onExited?: () => void;
};

/**
 * Full-screen status: pending or error before the product UI exists (auth checks, redirects).
 * Pending is typography only: a huge «ЗАГРУЗКА» whose letters melt one at a time, each straight into the
 * display glyph of the product name's letter, then back; without a name every letter melts into itself. When
 * loading is over (`exiting`) the letters melt and are sucked into the menu of the page underneath. Error is
 * a calm static title.
 */
export function AtmosphereStatusScreen({
	tone = "pending",
	title,
	description,
	word = uiText("Загрузка"),
	name,
	actions,
	footer,
	headingAs: Heading = "h1",
	fullscreen = true,
	exiting = false,
	exitTarget,
	onExited,
	className,
	...props
}: AtmosphereStatusScreenProps) {
	const error = tone === "error";
	const body = (
		<>
			{description ? <div className={styles.description}>{description}</div> : null}
			{actions ? <div className={styles.actions}>{actions}</div> : null}
			{footer ? <div className={styles.footer}>{footer}</div> : null}
		</>
	);
	return (
		<div
			{...props}
			className={cn(styles.root, className)}
			role={error ? "alert" : "status"}
			aria-live={error ? undefined : "polite"}
			aria-busy={error ? undefined : !exiting}
			inert={exiting || undefined}
			data-atmosphere-status={tone}
			data-tone={tone}
			data-fullscreen={fullscreen ? "true" : "false"}
			data-exiting={exiting ? "true" : undefined}
		>
			{error ? (
				<div className={styles.content}>
					<Heading className={styles.title}>{title}</Heading>
					{body}
					{exiting ? <AtmosphereStatusExitFade onExited={onExited} /> : null}
				</div>
			) : (
				<>
					<Heading className={styles.visuallyHidden}>{title}</Heading>
					<AtmosphereStatusWord
						word={word}
						name={name}
						exiting={exiting}
						exitTarget={exitTarget}
						onExited={onExited}
					/>
					{description || actions || footer ? (
						<div className={cn(styles.content, styles.below)}>{body}</div>
					) : null}
				</>
			)}
		</div>
	);
}
