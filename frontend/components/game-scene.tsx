"use client";

import {useEffect, useRef, useState} from "react";
import {useAtmosphereMotion} from "@jourloy/00/components";
import {t} from "@/lib/language";
import {agentMark, AgentMark} from "./agent-mark";
import type {createGame} from "./game-world";
import styles from "./landing.module.css";

export function GameScene() {
	const canvas = useRef<HTMLCanvasElement>(null);
	const game = useRef<ReturnType<typeof createGame>>(null);
	const motion = useAtmosphereMotion();
	const [visible, setVisible] = useState(false);
	const [speech, setSpeech] = useState("");

	useEffect(() => {
		const element = canvas.current!;
		let inView = false;
		const update = () => setVisible(inView && !document.hidden);
		const observer = new IntersectionObserver(([entry]) => {
			inView = entry.isIntersecting;
			update();
		});
		observer.observe(element);
		document.addEventListener("visibilitychange", update);
		return () => {
			observer.disconnect();
			document.removeEventListener("visibilitychange", update);
			game.current?.dispose();
			game.current = null;
		};
	}, []);

	useEffect(() => {
		if (!visible || motion !== "run") return;
		let cancelled = false;
		let timer: number;
		void import("./game-world").then(({createGame, fps}) => {
			if (cancelled) return;
			const world = (game.current ??= createGame(canvas.current!));
			if (!world) return;
			const draw = () => setSpeech(world.nextFrame());
			draw();
			timer = window.setInterval(draw, 1000 / fps);
		});
		return () => {
			cancelled = true;
			window.clearInterval(timer);
		};
	}, [visible, motion]);

	const animated = speech && motion !== "off";
	const speaker = animated && agentMark(speech);
	return (
		<div
			className={styles.game}
			data-playing={animated || undefined}
			role="img"
			aria-label={t("Claude builds floating islands, Codex plants trees and plays through the level, and Antigravity checks that the cat collects both gems. Claude packs the game into a cartridge and takes it to the store.")}
		>
			<canvas ref={canvas} width="300" height="100" aria-hidden="true" />
			<span className={styles.speech} aria-hidden="true">
				{speaker && <AgentMark mark={speaker} />}
				{animated ? speech : t("Let’s make a game!")}
			</span>
		</div>
	);
}
