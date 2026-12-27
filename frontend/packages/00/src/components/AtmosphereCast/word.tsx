"use client";

import {useEffect, useRef, type CSSProperties, type ReactNode} from "react";
import {useAtmosphereMotion} from "../../use-atmosphere-motion";
import {cn} from "../../utils";
import {atmosphereCastProps} from "./props";
import styles from "./word.module.css";

export type AtmosphereCastLetter = {
	/** The letter, or an `svg` or `img` that stands for it: the word gives it its size. */
	content: ReactNode;
	/** Coloured, like the chosen figures of the page. The others are paper. */
	foil?: boolean;
	/** A letter that rises above the others: "d", "l", "b" and every capital. */
	tall?: boolean;
	/** A wide letter: "m", "w". */
	wide?: boolean;
};

const share = (value: number) => Math.min(1, Math.max(0, value));

/**
 * The name of the product as one casting at the end of a page, inside `AtmosphereCast` (00.md section 20.19). The letters rise
 * from below one after another as the reader comes to them. The word is a decoration: the name itself stands in the footer.
 */
export function AtmosphereCastWord({letters, className}: {letters: readonly AtmosphereCastLetter[]; className?: string}) {
	const word = useRef<HTMLDivElement>(null);
	const motion = useAtmosphereMotion();
	useEffect(() => {
		const root = word.current;
		if (!root || motion !== "run") return;
		const each = [...root.children] as HTMLElement[];
		let frame = 0;
		const rise = () => {
			frame = requestAnimationFrame(rise);
			const box = root.getBoundingClientRect();
			const come = share((innerHeight - box.top) / Math.min(innerHeight * 0.6, box.height * 2));
			each.forEach((letter, index) => {
				const up = share(come * (1 + (each.length - 1) * 0.2) - index * 0.18);
				const place = `translateY(${((1 - up) * 150).toFixed(1)}px)`;
				if (letter.style.transform !== place) letter.style.transform = place;
			});
		};
		const watch = new IntersectionObserver(
			([entry]) => {
				cancelAnimationFrame(frame);
				if (entry!.isIntersecting) rise();
			},
			{rootMargin: "80px"}
		);
		watch.observe(root);
		return () => {
			watch.disconnect();
			cancelAnimationFrame(frame);
			for (const letter of each) letter.style.transform = "";
		};
	}, [motion, letters.length]);
	return (
		<div className={cn(styles.box, className)} data-slot="cast-word" aria-hidden="true">
			<div ref={word} className={styles.word} style={{"--letters": letters.length} as CSSProperties}>
				{letters.map(({content, foil, tall, wide}, index) => (
					<span
						key={index}
						{...atmosphereCastProps(foil ? "foil" : "paper", {group: "word", radius: 16})}
						className={styles.letter}
						data-tall={tall || undefined}
						data-wide={wide || undefined}
					>
						{content}
					</span>
				))}
			</div>
		</div>
	);
}
