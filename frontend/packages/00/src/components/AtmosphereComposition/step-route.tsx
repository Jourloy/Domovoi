"use client";
import {useEffect, useRef, useState} from "react";
import {AtmosphereMotionPath} from "../AtmosphereMotion";
import styles from "./composition.module.css";

/** Measure layout boxes, not the entrance transforms of their children. */
export function StepRoute({count}: {count: number}) {
	const ref = useRef<HTMLDivElement>(null);
	const [route, setRoute] = useState({viewBox: "0 0 1 1", paths: [] as string[]});
	useEffect(() => {
		const track = ref.current?.closest("ol");
		if (!track || !("ResizeObserver" in window)) return;
		const measure = () => {
			const cards = Array.from(track.children).filter(
				(child): child is HTMLLIElement =>
					child.tagName === "LI" && !child.hasAttribute("aria-hidden")
			);
			const paths = cards.slice(0, -1).map((from, i) => {
				const to = cards[i + 1]!;
				if (Math.abs(from.offsetTop - to.offsetTop) < 2) {
					const x1 = from.offsetLeft + from.offsetWidth + 4,
						x2 = to.offsetLeft - 4;
					const y = from.offsetTop + 32,
						mid = (x1 + x2) / 2;
					return `M ${x1} ${y} C ${mid} ${y - 12} ${mid} ${y + 12} ${x2} ${y}`;
				}
				const y1 = from.offsetTop + from.offsetHeight + 4,
					y2 = to.offsetTop - 4;
				const x1 = from.offsetLeft + from.offsetWidth / 2,
					x2 = to.offsetLeft + to.offsetWidth / 2;
				return `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`;
			});
			setRoute({viewBox: `0 0 ${track.clientWidth} ${track.clientHeight}`, paths});
		};
		const observer = new ResizeObserver(measure);
		observer.observe(track);
		Array.from(track.children).forEach(child => observer.observe(child));
		measure();
		return () => observer.disconnect();
	}, [count]);
	return (
		<div ref={ref} className={styles.stepRoute}>
			<AtmosphereMotionPath {...route} delay={740} />
		</div>
	);
}
