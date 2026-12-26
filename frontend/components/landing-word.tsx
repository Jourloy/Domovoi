"use client";

import {useRef} from "react";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {clamp, useLoop, useStill} from "./landing-motion";
import {Soul} from "./landing-soul";
import styles from "./landing-word.module.css";

const letters = ["d", "claude", "m", "codex", "v", "antigravity", "i"] as const;

/** The name of the product as one casting at the end of the page: the three agents are its round letters. */
export function LandingWord() {
	const root = useRef<HTMLDivElement>(null);
	const close = (moving: boolean) => {
		const box = root.current!.getBoundingClientRect();
		const share = moving ? clamp((innerHeight - box.top) / Math.min(innerHeight * 0.6, box.height * 2)) : 1;
		([...root.current!.children] as HTMLElement[]).forEach((letter, index) => {
			letter.style.transform = `translateY(${((1 - clamp(share * 2.2 - index * 0.18)) * 150).toFixed(1)}px)`;
		});
	};
	useLoop(root, () => close(true));
	useStill(() => close(false));
	return (
		<div ref={root} className={styles.word} aria-hidden="true">
			{letters.map(letter =>
				letter === "claude" || letter === "codex" || letter === "antigravity" ? (
					<span key={letter} {...atmosphereCastProps("foil", {group: "word", radius: 16})}>
						<Soul mark={letter} size={128} />
					</span>
				) : (
					<span key={letter} {...atmosphereCastProps("paper", {group: "word", radius: 16})}>
						{letter}
					</span>
				)
			)}
		</div>
	);
}
