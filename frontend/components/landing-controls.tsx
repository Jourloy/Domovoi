"use client";

import Image from "next/image";
import {useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject} from "react";
import {ExpandIcon, PauseIcon, PlayIcon} from "lucide-react";
import {setAtmosphereMotionPaused, useAtmosphereMotion} from "@jourloy/00/components";
import {atmosphereDropGroupProps, atmosphereDropProps} from "@jourloy/00/components/AtmosphereMerge";
import {t} from "@/lib/language";
import styles from "./landing.module.css";
import sections from "./landing-sections.module.css";

export function MotionToggle() {
	const motion = useAtmosphereMotion();
	useEffect(
		() => () => {
			setAtmosphereMotionPaused(false);
		},
		[]
	);
	if (motion === "off") return null;
	const paused = motion === "paused";
	const label = paused ? t("Resume animations") : t("Pause animations");
	const Icon = paused ? PlayIcon : PauseIcon;
	return (
		<button
			type="button"
			{...atmosphereDropProps()}
			className={styles.round}
			aria-label={label}
			title={label}
			onClick={() => setAtmosphereMotionPaused(!paused)}
		>
			<Icon size={16} aria-hidden="true" />
		</button>
	);
}

const screens = [
	{
		get name() { return t("Overview"); },
		file: "overview",
		get alt() { return t("Computer load, a Blender render in a heavy slot, two agents at work and three issues in the queue."); },
		get detail() { return t("Follow runs as they happen. Pause the queue or move an urgent issue to the front."); },
	},
	{
		get name() { return t("History"); },
		file: "history",
		get alt() { return t("A list of recent runs with their agents, kinds of work, results, tokens and duration."); },
		get detail() { return t("See which runs finished and which failed. Open a run to read its log."); },
	},
	{
		get name() { return t("Projects"); },
		file: "projects",
		get alt() { return t("Projects of the workspace with the folder of each one on this computer."); },
		get detail() { return t("Point each project at its folder. A project can also belong to another computer."); },
	},
	{
		get name() { return t("Agents"); },
		file: "agents",
		get alt() { return t("Cards of Claude and Codex with their model, permission mode and path to the command-line tool."); },
		get detail() { return t("Check which agents are ready, what they run with and where Domovoi found them."); },
	},
	{
		get name() { return t("Settings"); },
		file: "settings",
		get alt() { return t("Settings of the MCP server, the appearance and the sounds."); },
		get detail() { return t("Switch the MCP server, choose a theme and decide when Domovoi makes a sound."); },
	},
] as const;

export function DesktopPreview() {
	const [selected, setSelected] = useState(0);
	const screen = screens[selected];
	return (
		<>
			<div {...atmosphereDropGroupProps(34)}>
				<div role="group" aria-label={t("Desktop preview")} className={`${styles.pick} ${sections.tabs}`}>
					{screens.map((item, index) => (
						<button
							key={item.name}
							type="button"
							{...atmosphereDropProps()}
							aria-pressed={selected === index}
							onClick={() => setSelected(index)}
						>
							{item.name}
						</button>
					))}
				</div>
				<div {...atmosphereDropProps("ink")} className={sections.screen}>
					{["light", "dark"].map(theme => [theme, `/desktop/${screen.file}-${theme}.webp`]).map(([theme, src]) => (
						<a
							key={src}
							href={src}
							target="_blank"
							rel="noopener"
							data-preview={theme}
							aria-label={t("Open full-size {name} screenshot in a new tab", {name: screen.name})}
						>
							<Image src={src} alt={screen.alt} width={2480} height={1760} unoptimized />
							<ExpandIcon size={18} aria-hidden="true" />
						</a>
					))}
				</div>
			</div>
			<p aria-live="polite" className={styles.lead}>
				{screen.detail}
			</p>
		</>
	);
}

/** Sets `--apart` on a group of drops: 1 when it comes into view, 0 by the time it is read. */
export function useClosing(group: RefObject<HTMLElement | null>) {
	const motion = useAtmosphereMotion();
	useEffect(() => {
		const node = group.current!;
		if (motion !== "run") return;
		const close = () => {
			const passed = (innerHeight * 0.86 - node.getBoundingClientRect().top) / (innerHeight * 0.5);
			node.style.setProperty("--apart", String(1 - Math.min(1, Math.max(0, passed))));
		};
		close();
		window.addEventListener("scroll", close, {passive: true});
		return () => {
			window.removeEventListener("scroll", close);
			node.style.removeProperty("--apart");
		};
	}, [group, motion]);
}

/** The steps of a process: far apart when they come into view, one body by the time they are read. */
export function ClosingSteps({children}: {children: ReactNode}) {
	const list = useRef<HTMLOListElement>(null);
	useClosing(list);
	return (
		<ol {...atmosphereDropGroupProps(60)} className={sections.steps} ref={list}>
			{children}
		</ol>
	);
}

/** What crosses from the computer to the site: small drops that leave one card and join the other. */
export function Crossing() {
	const root = useRef<HTMLSpanElement>(null);
	const motion = useAtmosphereMotion();
	const [visible, setVisible] = useState(false);
	useEffect(() => {
		const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
		observer.observe(root.current!);
		return () => observer.disconnect();
	}, []);
	return (
		<span ref={root} className={sections.crossing} data-a00-loop={visible && motion === "run" ? "running" : "paused"} aria-hidden="true">
			{[0, 1, 2, 3].map(index => (
				<i key={index} {...atmosphereDropProps("yellow", "rigid")} style={{"--index": index} as CSSProperties} />
			))}
		</span>
	);
}
