"use client";

import {
	useId,
	useRef,
	useState,
	type ButtonHTMLAttributes,
	type HTMLAttributes,
	type ReactNode,
} from "react";
import {cn} from "../../utils";
import {useAtmosphereMotion} from "../../use-atmosphere-motion";
import {AtmosphereReveal} from "../AtmosphereReveal";
import styles from "./shift.module.css";

export type AtmosphereShiftTitleProps = {
	lines: readonly ReactNode[];
	className?: string;
	correction?: {
		removed: string;
		replacement: string;
		replayLabel: string;
		/** Optional product lettering. The text remains the accessible replacement. */
		drawing?: ReactNode;
	};
};

/** Inline contents of a real heading. The crossed-out word never enters its accessible name. */
export function AtmosphereShiftTitle({lines, correction, className}: AtmosphereShiftTitleProps) {
	const id = useId();
	const [run, setRun] = useState(0);
	const root = useRef<HTMLSpanElement>(null);
	const motion = useAtmosphereMotion(root);
	return (
		<span ref={root} className={cn(styles.title, className)} data-slot="shift-title">
			{lines.map((line, i) => (
				<span key={i} className={styles.line}>
					{line}{" "}
				</span>
			))}
			{correction && (
				<span className={styles.fix}>
					<span className={styles.ink} key={run} aria-hidden="true">
						<del>
							{correction.removed}
							<svg viewBox="0 0 220 86" preserveAspectRatio="none">
								<mask
									id={id}
									maskUnits="userSpaceOnUse"
									x="0"
									y="0"
									width="220"
									height="86"
								>
									<g fill="none" stroke="white" strokeWidth="30" strokeLinecap="round">
										<path pathLength="1" d="M-18 56Q91 18 227 12" />
										<path pathLength="1" d="M230 16L-10 78" />
										<path pathLength="1" d="M-12 78Q75 53 237 45" />
									</g>
								</mask>
								<path
									mask={`url(#${id})`}
									d="M1 45Q77 26 206 15L200 19L216 18L210 24L46 63Q127 44 217 45L210 52Q132 50 18 75L10 72L16 66L134 29Q73 40 4 55L7 51Z M14 39Q115 18 204 12L119 23ZM28 77L104 60L51 74ZM75 36L213 7L146 23Z"
								/>
							</svg>
						</del>
						<span className={styles.hand}>
							{correction.drawing ?? correction.replacement}
						</span>
					</span>
					<span className={styles.read}>{correction.replacement}</span>
					{motion === "run" && (
						<button
							type="button"
							className={styles.replay}
							aria-label={correction.replayLabel}
							title={correction.replayLabel}
							onClick={() => setRun(n => n + 1)}
						/>
					)}
				</span>
			)}
		</span>
	);
}

export function AtmosphereCircled({children}: {children: ReactNode}) {
	return (
		<AtmosphereReveal as="span" effect="none" className={styles.circle}>
			{children}
			<svg viewBox="0 0 248 94" aria-hidden="true" preserveAspectRatio="none">
				<path
					pathLength="1"
					d="M204 16C165 -6 14 7 8 51S186 101 232 57S134 -1 59 22"
					fill="none"
					stroke="currentColor"
					strokeLinecap="round"
					strokeWidth="4"
				/>
			</svg>
		</AtmosphereReveal>
	);
}

export function AtmosphereNote({className, ...props}: HTMLAttributes<HTMLSpanElement>) {
	return <span {...props} className={cn(styles.note, className)} />;
}

export type AtmosphereStickerProps = ButtonHTMLAttributes<HTMLButtonElement> & {"aria-label": string};

export function AtmosphereSticker({className, ...props}: AtmosphereStickerProps) {
	return <button type="button" {...props} className={cn(styles.sticker, className)} />;
}
