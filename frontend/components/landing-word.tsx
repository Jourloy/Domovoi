"use client";

import {useRef} from "react";
import {atmosphereDropGroupProps, atmosphereDropProps} from "@jourloy/00/components/AtmosphereMerge";
import {AgentMark} from "./agent-mark";
import {useClosing} from "./landing-controls";
import {tones} from "./landing-night";
import styles from "./landing-word.module.css";

const letters = ["d", "claude", "m", "codex", "v", "antigravity", "i"] as const;

/** The name of the product as one drop at the end of the page: the three agents are its round letters. */
export function LandingWord() {
	const root = useRef<HTMLDivElement>(null);
	useClosing(root);
	return (
		<div ref={root} {...atmosphereDropGroupProps(46)} className={styles.word} aria-hidden="true">
			{letters.map(letter => (
				<span key={letter}>
					{letter === "claude" || letter === "codex" || letter === "antigravity" ? (
						<i {...atmosphereDropProps(tones[letter])} data-agent="">
							<AgentMark mark={letter} />
						</i>
					) : (
						<i {...atmosphereDropProps()} data-letter={letter}>
							{letter}
						</i>
					)}
				</span>
			))}
		</div>
	);
}
