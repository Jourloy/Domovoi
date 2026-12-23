"use client";

import Image from "next/image";
import {useEffect, useState} from "react";
import {ExpandIcon, PauseIcon, PlayIcon} from "lucide-react";
import {setAtmosphereMotionPaused, useAtmosphereMotion} from "@jourloy/00/components";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import styles from "./landing.module.css";

export function MotionToggle() {
	const motion = useAtmosphereMotion();
	useEffect(
		() => () => {
			setAtmosphereMotionPaused(false);
		},
		[]
	);
	if (motion === "off") return <span className={styles.pauseSlot} aria-hidden="true" />;
	const paused = motion === "paused";
	const label = paused ? "Resume animations" : "Pause animations";
	const Icon = paused ? PlayIcon : PauseIcon;
	return (
		<button
			type="button"
			className={styles.pause}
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
		name: "Overview",
		file: "overview",
		alt: "Computer load, a Blender render in a heavy slot, two agents at work and three issues in the queue.",
		detail: "Follow runs as they happen. Pause the queue or move an urgent issue to the front.",
	},
	{
		name: "History",
		file: "history",
		alt: "A list of recent runs with their agents, kinds of work, results, tokens and duration.",
		detail: "See which runs finished and which failed. Open a run to read its log.",
	},
	{
		name: "Projects",
		file: "projects",
		alt: "Projects of the workspace with the folder of each one on this computer.",
		detail: "Point each project at its folder. A project can also belong to another computer.",
	},
	{
		name: "Agents",
		file: "agents",
		alt: "Cards of Claude and Codex with their model, permission mode and path to the command-line tool.",
		detail: "Check which agents are ready, what they run with and where Domovoi found them.",
	},
	{
		name: "Settings",
		file: "settings",
		alt: "Settings of the MCP server, the appearance and the sounds.",
		detail: "Switch the MCP server, choose a theme and decide when Domovoi makes a sound.",
	},
] as const;

export function DesktopPreview() {
	const [selected, setSelected] = useState(0);
	const screen = screens[selected];
	return (
		<>
			<div>
				<h2 id="desktop-title" className={styles.desktopTitle}>
					On your <br />
					machine
				</h2>
				<p className={styles.lead}>
					Domovoi stays in your system tray. Set a daily run limit and choose how many issues
					agents can work on at once.
				</p>
				<div role="group" aria-label="Desktop preview" className={styles.switcher}>
					{screens.map((item, index) => (
						<button
							key={item.name}
							type="button"
							aria-pressed={selected === index}
							onClick={() => setSelected(index)}
						>
							{item.name}
						</button>
					))}
				</div>
				<p aria-live="polite" className={styles.caption}>
					{screen.detail}
				</p>
			</div>
			<AtmosphereWindow
				className={styles.desktopWindow}
				as="figure"
				title={`Desktop / ${screen.name}`}
				titleAside="Sample data"
			>
				{["light", "dark"].map(theme => [theme, `/desktop/${screen.file}-${theme}.webp`]).map(([theme, src]) => (
					<a
						key={src}
						href={src}
						target="_blank"
						rel="noopener"
						className={styles.preview}
						data-preview={theme}
						aria-label={`Open full-size ${screen.name} screenshot in a new tab`}
					>
						<Image src={src} alt={screen.alt} width={2480} height={1760} unoptimized />
						<ExpandIcon size={18} aria-hidden="true" />
					</a>
				))}
			</AtmosphereWindow>
		</>
	);
}
