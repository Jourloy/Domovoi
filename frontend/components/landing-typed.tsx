"use client";

import {useEffect, useEffectEvent, useState} from "react";
import {useAtmosphereMotion} from "@jourloy/00/components";
import styles from "./landing-soul.module.css";

/**
 * Prints a text where it will stay: the rest of it already holds its place. A new text is printed too; the first one only with `play`.
 * A screen reader gets the whole text at once.
 */
export function Typed({text, play = false, onDone}: {text: string; play?: boolean; onDone?: () => void}) {
	const motion = useAtmosphereMotion();
	const [state, setState] = useState({text, shown: play ? 0 : Infinity});
	if (state.text !== text) setState({text, shown: 0});
	const typing = state.shown < text.length;
	const finish = useEffectEvent(() => onDone?.());
	useEffect(() => {
		if (!typing) return;
		if (motion !== "run") {
			const timer = window.setTimeout(() => {
				setState({text, shown: text.length});
				finish();
			});
			return () => window.clearTimeout(timer);
		}
		let shown = 0;
		const timer = window.setInterval(() => {
			shown += 2;
			setState({text, shown});
			if (shown < text.length) return;
			window.clearInterval(timer);
			finish();
		}, 26);
		return () => window.clearInterval(timer);
	}, [typing, text, motion]);
	if (state.shown === Infinity) return text;
	return (
		<>
			<span className={styles.hidden}>{text}</span>
			<span aria-hidden="true">
				{text.slice(0, state.shown)}
				<span className={styles.rest}>{text.slice(state.shown)}</span>
			</span>
		</>
	);
}
