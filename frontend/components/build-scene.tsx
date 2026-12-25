"use client";

import {useEffect, useRef, useState, type ReactNode} from "react";
import {useAtmosphereMotion} from "@jourloy/00/components";
import type {User} from "@/lib/api";
import type {BuildActivity} from "@/lib/builds";
import {t} from "@/lib/language";
import {agentMark, AgentMark} from "./agent-mark";
import type {createBuild} from "./build-world";
import {useWorkspace} from "./workspace";
import styles from "./build-scene.module.css";

export function BuildScene({activity, assignee, fallback}: {activity: BuildActivity; assignee: User | null; fallback?: ReactNode}) {
	const ws = useWorkspace();
	const {stage, agentId, text} = activity;
	const name = agentId && (agentId === assignee?.id ? assignee.name : ws.member(agentId)?.name);
	const mark = agentMark(name ?? "");
	const caption = agentId ? `${name || t("Agent")} ${text}` : text;
	const canvas = useRef<HTMLCanvasElement>(null);
	const world = useRef<ReturnType<typeof createBuild>>(null);
	const motion = useAtmosphereMotion();
	const [visible, setVisible] = useState(false);
	const [unsupported, setUnsupported] = useState(false);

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
			world.current?.dispose();
			world.current = null;
		};
	}, []);

	useEffect(() => {
		if (!visible || unsupported) return;
		let cancelled = false;
		let timer: number;
		void import("./build-world").then(({createBuild, fps}) => {
			if (cancelled) return;
			const scene = (world.current ??= createBuild(canvas.current!));
			if (!scene) {
				setUnsupported(true);
				return;
			}
			const draw = () => scene.draw(stage, mark, motion === "run");
			draw();
			if (motion === "run") timer = window.setInterval(draw, 1000 / fps);
		});
		return () => {
			cancelled = true;
			window.clearInterval(timer);
		};
	}, [visible, motion, stage, mark, unsupported]);

	return (
		<div className={styles.scene} role="img" aria-label={caption}>
			{stage !== "analysis_review" ? (
				<span className={styles.speech} aria-hidden="true">
					{mark ? <AgentMark mark={mark} /> : null}
					{caption}
				</span>
			) : null}
			{unsupported && fallback ? fallback : <canvas ref={canvas} width="300" height="100" aria-hidden="true" />}
		</div>
	);
}
