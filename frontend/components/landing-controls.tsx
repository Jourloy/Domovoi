"use client";

import Image from "next/image";
import {useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode} from "react";
import {ExpandIcon, MoonIcon, PauseIcon, PlayIcon, SunIcon} from "lucide-react";
import {useTheme} from "next-themes";
import {AtmosphereIcon, setAtmosphereMotionPaused, useAtmosphereMotion} from "@jourloy/00/components";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {t} from "@/lib/language";
import {clamp, dither, hop, mix, useLoop, useStill} from "./landing-motion";
import {Choice} from "./landing-sections";
import {Soul, type Agent} from "./landing-soul";
import {Link} from "./navigation";
import styles from "./landing.module.css";
import sections from "./landing-sections.module.css";

/* ---------- The bar ---------- */

/** The colour glides to the link under the pointer. */
export function SiteNav({links}: {links: {href: string; label: string}[]}) {
	const [over, setOver] = useState("");
	return (
		<nav aria-label={t("Page sections")} onPointerLeave={() => setOver("")}>
			{links.map(({href, label}) => (
				<Link
					key={href}
					href={href}
					{...atmosphereCastProps(over === href && "foil", {name: "nav", radius: 12, plain: true})}
					onPointerEnter={event => event.pointerType === "mouse" && setOver(href)}
				>
					{label}
				</Link>
			))}
		</nav>
	);
}

export function ThemeToggle() {
	const {resolvedTheme, setTheme} = useTheme();
	return (
		<button
			type="button"
			{...atmosphereCastProps("paper", {radius: 12})}
			className={`${styles.round} ${styles.theme}`}
			aria-label={t("Theme")}
			title={t("Theme")}
			onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
		>
			<MoonIcon size={18} aria-hidden="true" />
			<SunIcon size={18} aria-hidden="true" />
		</button>
	);
}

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
			{...atmosphereCastProps("paper", {radius: 12})}
			className={`${styles.round} ${styles.motion}`}
			aria-label={label}
			title={label}
			onClick={() => setAtmosphereMotionPaused(!paused)}
		>
			<Icon size={18} aria-hidden="true" />
		</button>
	);
}

/* ---------- Two belts with what the agents do; scrolling pushes them ---------- */

const crew: Agent[] = ["claude", "codex", "antigravity"];

export function Belts({abilities}: {abilities: string[]}) {
	const root = useRef<HTMLElement>(null);
	const belts = useRef<(HTMLDivElement | null)[]>([]);
	const state = useRef([
		{x: 0, way: -1, speed: 1, held: false},
		{x: -200, way: 1, speed: 1, held: false},
	]);
	const push = useRef(0);
	useEffect(() => {
		let seen = scrollY;
		const scroll = () => {
			push.current = clamp(push.current + (scrollY - seen) * 0.9, -700, 700);
			seen = scrollY;
		};
		window.addEventListener("scroll", scroll, {passive: true});
		return () => window.removeEventListener("scroll", scroll);
	}, []);
	useLoop(root, dt => {
		push.current *= Math.exp(-dt * 3);
		state.current.forEach((belt, index) => {
			const element = belts.current[index]!;
			const third = element.scrollWidth / 3;
			belt.speed += ((belt.held ? 0 : 1) - belt.speed) * dt * 5;
			belt.x = (belt.x + belt.way * (46 * belt.speed + Math.abs(push.current)) * dt) % third;
			element.style.transform = `translateX(${(belt.x > 0 ? belt.x - third : belt.x).toFixed(1)}px)`;
		});
	});
	return (
		<section ref={root} className={sections.strip} role="img" aria-label={`${t("What agents do")}: ${abilities.join(", ")}`}>
			{[0, 1].map(row => (
				<div
					key={row}
					ref={node => {
						belts.current[row] = node;
					}}
					className={sections.belt}
					onPointerEnter={() => {
						state.current[row].held = true;
					}}
					onPointerLeave={() => {
						state.current[row].held = false;
					}}
				>
					{[0, 1, 2].flatMap(copy =>
						abilities.map((ability, index) => {
							const coloured = (index + row) % 3 === 0;
							return (
								<span key={`${copy} ${ability}`} {...atmosphereCastProps(coloured ? "foil" : "paper", {group: `belt ${row}`, join: "straight", rigid: true, radius: 0})}>
									{coloured ? <Soul mark={crew[((index + row) / 3) % 3]} /> : null}
									{ability}
								</span>
							);
						})
					)}
				</div>
			))}
		</section>
	);
}

/* ---------- The stairs: scrolling carries an issue down ---------- */

export function Stairs({steps}: {steps: {title: string; description: string}[]}) {
	const root = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLOListElement>(null);
	const courier = useRef<HTMLDivElement>(null);
	const way = useRef({x: NaN, y: 0, fall: 0});
	const [at, setAt] = useState(2);
	const [walks, setWalks] = useState(false);
	const states = [t("Todo"), t("In Progress"), t("In Review")];

	const carry = (dt: number) => {
		const moving = dt !== Infinity;
		const box = root.current!.getBoundingClientRect();
		const stairs = [...list.current!.children] as HTMLElement[];
		const across = innerWidth > 760;
		const rise = moving ? clamp((innerHeight * 0.95 - box.top) / (innerHeight * 0.45)) : 1;
		stairs.forEach((stair, index) => {
			stair.style.transform = `translateY(${((1 - clamp(rise * 2 - index * 0.45)) * 180).toFixed(1)}px)`;
		});
		const share = moving ? clamp((innerHeight * 0.62 - box.top) / (innerHeight * 0.55 + (across ? 0 : box.height * 0.6))) : 1;
		const [first, , last] = stairs;
		let x, y, step;
		if (across) {
			// The ticket beside the agent stays on the page.
			x = mix(first.offsetLeft + first.offsetWidth * 0.55, Math.min(last.offsetLeft + last.offsetWidth * 0.62, box.width - 200), share);
			step = stairs.findLastIndex(stair => x! + 32 >= stair.offsetLeft);
			y = stairs[step].offsetTop;
		} else {
			step = Math.round(share * 2);
			x = stairs[step].offsetLeft + stairs[step].offsetWidth - 210;
			y = stairs[step].offsetTop + 92;
		}
		const now = way.current;
		if (Number.isNaN(now.x) || !moving) Object.assign(now, {x, y});
		setWalks(moving && Math.abs(x - now.x) > 2);
		if (moving) now.x += (x - now.x) * Math.min(1, dt * 9);
		// It falls down a stair and goes up at once.
		now.fall = now.y < y ? now.fall + 2600 * (moving ? dt : 0) : 0;
		now.y = now.y < y ? Math.min(y, now.y + now.fall * (moving ? dt : 0)) : y;
		courier.current!.style.transform = `translate(${now.x.toFixed(1)}px, ${now.y.toFixed(1)}px)`;
		setAt(step);
	};
	useLoop(root, carry);
	useStill(() => carry(Infinity));

	return (
		<div ref={root} className={sections.stairs}>
			<ol ref={list} className={sections.steps}>
				{steps.map(({title, description}, index) => (
					<li key={title} {...atmosphereCastProps("foil", {group: "steps", radius: 16})} style={{"--index": index} as CSSProperties}>
						<b aria-hidden="true">{index + 1}</b>
						<h3>{title}</h3>
						<p>{description}</p>
					</li>
				))}
			</ol>
			<div ref={courier} className={sections.courier} data-walk={walks || undefined} aria-hidden="true">
				<span {...atmosphereCastProps("paper", {radius: 8, rigid: true})} className={sections.ticket}>
					<code>DOM-42</code>
					<strong>{states[at]}</strong>
				</span>
				<Soul mark="codex" size={64} />
			</div>
		</div>
	);
}

/* ---------- The screens of the desktop app dissolve one into another ---------- */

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
		get alt() { return t("Settings of the MCP server, the integrations and the appearance."); },
		get detail() { return t("Switch the MCP server, choose a theme and decide when Domovoi makes a sound."); },
	},
] as const;

/** The side of a pixel that dissolves. */
const PIXEL = 8;

export function DesktopPreview() {
	const [selected, setSelected] = useState(0);
	const box = useRef<HTMLDivElement>(null);
	const veil = useRef<HTMLCanvasElement>(null);
	const frame = useRef(0);
	const motion = useAtmosphereMotion();
	const screen = screens[selected];
	useEffect(() => () => cancelAnimationFrame(frame.current), []);

	/** Keeps the old screen on a canvas over the new one and takes it away pixel by pixel. */
	const choose = (index: number) => {
		cancelAnimationFrame(frame.current);
		const pen = veil.current!.getContext("2d")!;
		const old = [...box.current!.querySelectorAll("img")].find(image => image.offsetWidth);
		setSelected(index);
		pen.clearRect(0, 0, veil.current!.width, veil.current!.height);
		if (motion !== "run" || !old?.complete || !old.naturalWidth || index === selected) return;
		const width = Math.ceil(old.clientWidth / PIXEL) * PIXEL;
		const height = Math.ceil(old.clientHeight / PIXEL) * PIXEL;
		Object.assign(veil.current!, {width, height});
		pen.drawImage(old, 0, 0, width, height);
		let level = 0;
		let began = 0;
		const melt = (now: number) => {
			const next = [...box.current!.querySelectorAll("img")].find(image => image.offsetWidth);
			// The new screen is still on its way: the old one waits for it, though not for ever.
			if (!began && (next?.complete || now - asked > 3000)) began = now;
			for (; began && level < Math.min(16, (now - began) / 34); level++) {
				const cell = dither.indexOf(level);
				for (let y = Math.floor(cell / 4) * PIXEL; y < height; y += PIXEL * 4)
					for (let x = (cell % 4) * PIXEL; x < width; x += PIXEL * 4) pen.clearRect(x, y, PIXEL, PIXEL);
			}
			if (level < 16) frame.current = requestAnimationFrame(melt);
		};
		const asked = performance.now();
		frame.current = requestAnimationFrame(melt);
	};

	return (
		<>
			<Choice label={t("Desktop preview")} items={screens.map(item => item.name)} value={selected} onChange={choose} tabs="screens" material="foil" />
			<div ref={box} {...atmosphereCastProps("foil", {group: "screens", radius: 16})} className={sections.screen}>
				{["light", "dark"].map(theme => {
					const src = `/desktop/${screen.file}-${theme}.webp`;
					return (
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
					);
				})}
				<canvas ref={veil} aria-hidden="true" />
			</div>
			<p aria-live="polite" className={styles.lead}>
				{screen.detail}
			</p>
		</>
	);
}

/* ---------- What crosses from the computer to the site: a result goes through, a key turns back ---------- */

export function Crossing({children}: {children: [ReactNode, ReactNode]}) {
	const root = useRef<HTMLDivElement>(null);
	const gate = useRef<HTMLSpanElement>(null);
	const parcels = useRef<(HTMLSpanElement | null)[]>([]);
	const [away, setAway] = useState([true, true]);

	const cross = (time: number, still: boolean) => {
		const yard = root.current!.getBoundingClientRect();
		const [home, , site] = [...root.current!.children].map(child => child.getBoundingClientRect());
		const bridge = gate.current!.getBoundingClientRect();
		const across = site.left > home.right;
		const hidden = parcels.current.map((parcel, index) => {
			// They take turns, nine seconds for both.
			const phase = ((time / 9 + index / 2) % 1) * 2;
			const share = Math.min(1, phase);
			const shake = Math.floor(time * 12) % 2 ? 0.03 : 0;
			const go = !index ? share : share < 0.35 ? (share / 0.35) * 0.45 : share < 0.6 ? 0.45 + shake : 0.45 * (1 - (share - 0.6) / 0.4);
			const [from, to] = across ? [home.right - yard.left - 30, site.left - yard.left - 26] : [home.bottom - yard.top - 30, site.top - yard.top - 26];
			const along = mix(from, to, go);
			const side = across ? bridge.top + bridge.height / 2 - yard.top - 28 : bridge.left + bridge.width / 2 - yard.left - 28;
			parcel!.style.transform = across ? `translate(${along}px, ${side}px)` : `translate(${side}px, ${along}px)`;
			return phase > 1 && !still;
		});
		if (hidden.some((value, index) => value !== away[index])) setAway(hidden);
	};
	useLoop(root, (_, time) => cross(time, false));
	// Without motion a result is on its way and a key stays at home.
	useStill(() => cross(3.8, true));

	return (
		<div ref={root} className={sections.places}>
			{children[0]}
			<div className={sections.bridge}>
				<span ref={gate} {...atmosphereCastProps("paper", {group: "places", radius: 0})} />
				<p>{t("Only results cross")}</p>
			</div>
			{children[1]}
			{(["document", "access-key"] as const).map((name, index) => (
				<span
					key={name}
					ref={node => {
						parcels.current[index] = node;
					}}
					{...atmosphereCastProps("foil", {plain: true, rigid: true, radius: 16})}
					className={sections.parcel}
					hidden={away[index]}
					aria-hidden="true"
				>
					<AtmosphereIcon name={name} size={32} motion="never" />
				</span>
			))}
		</div>
	);
}

/* ---------- Files, questions and the end ---------- */

type File = {name: string; hint: string; href: string; size: string};

/** The installers; the one for the reader's own system is coloured. */
export function Files({files, label}: {files: File[]; label: string}) {
	const [mine, setMine] = useState(-1);
	useEffect(() => {
		const agent = navigator.userAgent;
		const system = /Windows/.test(agent) ? "Windows" : /Macintosh/.test(agent) ? "macOS" : /Linux/.test(agent) && !/Android/.test(agent) ? "Linux" : "";
		const timer = window.setTimeout(() => setMine(files.findIndex(file => file.name === system)));
		return () => window.clearTimeout(timer);
	}, [files]);
	return (
		<ul className={sections.files} aria-label={label}>
			{files.map(({name, hint, href, size}, index) => (
				<li key={href}>
					<a {...atmosphereCastProps(index === mine ? "foil" : "paper", {group: "files", join: "straight", radius: 12, hover: "foil"})} href={href}>
						<AtmosphereIcon name="downloads" size={32} motion="hover" />
						<strong>{name}</strong>
						<span>{hint}</span>
						<span>{size}</span>
					</a>
				</li>
			))}
		</ul>
	);
}

export function Questions({questions}: {questions: {title: string; answer: string}[]}) {
	const [open, setOpen] = useState(0);
	return (
		<div className={sections.questions}>
			{questions.map(({title, answer}, index) => (
				<details
					key={title}
					name="faq"
					{...atmosphereCastProps(index === open ? "foil" : "paper", {group: "faq", join: "straight", radius: 12, from: [0.97, 0.2]})}
					open={index === open}
					onToggle={event => {
						const {open: now} = event.currentTarget;
						setOpen(old => (now ? index : old === index ? -1 : old));
					}}
				>
					<summary>{title}</summary>
					<p>{answer}</p>
				</details>
			))}
		</div>
	);
}

/** The three agents stand on the last block of the page and jump. */
export function Trio({names}: {names: string[]}) {
	const motion = useAtmosphereMotion();
	const jump = (event: MouseEvent<HTMLButtonElement>) => {
		if (motion === "run") hop(event.currentTarget.firstElementChild);
	};
	return (
		<div className={sections.trio}>
			{crew.map((mark, index) => (
				<button key={mark} type="button" aria-label={names[index]} onClick={jump} onMouseEnter={jump}>
					<Soul mark={mark} size={128} />
				</button>
			))}
		</div>
	);
}
