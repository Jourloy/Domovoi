"use client";
import {useEffect, useRef, type HTMLAttributes, type ReactNode} from "react";
import {cn} from "../../utils";
import styles from "./window.module.css";
import {uiText} from "../../locale";

export type AtmosphereLiveStatusProps = Omit<HTMLAttributes<HTMLParagraphElement>, "children"> & {
	/** The words before the time. Default «Обновлено в». */
	label?: ReactNode;
	/** The time or the moment, already formatted: «20:46». */
	time?: ReactNode;
	/** Machine-readable value of the time (`dateTime` of the `<time>` element). */
	dateTime?: string;
};

/**
 * «● Обновлено в 20:46»: the status line of a live scene, Geist 13 muted, with a 6 px success dot and a slow pulse ring. The pulse is a
 * loop of the motion layer (00.md section 20.11): it stops under reduced motion (the dot stands still), while the line is off screen and
 * under the global pause. It is not a live region by itself: pass `role="status"` when the change of the time must be announced.
 */
export function AtmosphereLiveStatus({
	label = uiText("Обновлено в"),
	time,
	dateTime,
	className,
	...props
}: AtmosphereLiveStatusProps) {
	const ref = useRef<HTMLParagraphElement>(null);
	useEffect(() => {
		const element = ref.current;
		if (!element || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver(entries => {
			const visible = entries.some(entry => entry.isIntersecting);
			element.dataset.a00Live = visible ? "running" : "paused";
		});
		observer.observe(element);
		return () => {
			observer.disconnect();
			delete element.dataset.a00Live;
		};
	}, []);
	return (
		<p {...props} ref={ref} data-slot="live-status" className={cn(styles.live, className)}>
			<span className={styles.liveDot} aria-hidden="true" />
			<span>
				{label}
				{time != null ? (
					<>
						{" "}
						<time dateTime={dateTime} className={styles.liveTime}>
							{time}
						</time>
					</>
				) : null}
			</span>
		</p>
	);
}
