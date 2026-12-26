"use client";

import {useEffect, useRef, useState, type PointerEvent} from "react";
import {atmosphereInkSurfaceProps, useAtmosphereMotion} from "@jourloy/00/components";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {t} from "@/lib/language";
import {AgentMark} from "./agent-mark";
import {clamp, mix, useEntrance, useLoop} from "./landing-motion";
import {createSky} from "./landing-sky";
import {Soul, type Agent} from "./landing-soul";
import {Head} from "./landing-title";
import {Typed} from "./landing-typed";
import landing from "./landing.module.css";
import styles from "./landing-night.module.css";

type Block = {from: number; to: number; kind: "work" | "check" | "away"; agent: Agent};

const names: Record<Agent, string> = {get claude() { return t("Claude"); }, codex: "Codex", antigravity: "Antigravity"};

/** Minutes since the midnight before the night: 23:00 to 08:00. */
const START = 23 * 60;
const END = 32 * 60;
const at = (hours: number, minutes: number) => (hours < 12 ? hours + 24 : hours) * 60 + minutes;
const clock = (minute: number) =>
	`${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(Math.floor(minute % 60)).padStart(2, "0")}`;
const share = (minute: number) => ((minute - START) / (END - START)) * 100;

const rows: {id: string; title: string; end: "done" | "review" | "question"; blocks: Block[]}[] = [
	{
		id: "SHOP-51",
		get title() { return t("Add refunds to the API"); },
		end: "done",
		blocks: [
			{from: at(23, 5), to: at(0, 10), kind: "work", agent: "claude"},
			{from: at(0, 10), to: at(0, 30), kind: "check", agent: "codex"},
		],
	},
	{
		id: "SHOP-52",
		get title() { return t("Show refunds in the admin"); },
		end: "done",
		blocks: [
			{from: at(0, 30), to: at(2, 0), kind: "work", agent: "codex"},
			{from: at(2, 0), to: at(2, 20), kind: "check", agent: "claude"},
		],
	},
	{
		id: "SHOP-53",
		get title() { return t("Document refunds"); },
		end: "done",
		blocks: [
			{from: at(2, 20), to: at(3, 5), kind: "work", agent: "antigravity"},
			{from: at(3, 5), to: at(3, 20), kind: "check", agent: "claude"},
		],
	},
	{
		id: "GAME-12",
		get title() { return t("Render the harbour flyover"); },
		end: "review",
		blocks: [{from: at(23, 20), to: at(3, 40), kind: "work", agent: "claude"}],
	},
	{
		id: "SHOP-55",
		get title() { return t("Upgrade the test runner"); },
		end: "done",
		blocks: [
			{from: at(2, 20), to: at(3, 0), kind: "work", agent: "codex"},
			{from: at(3, 0), to: at(5, 0), kind: "away", agent: "codex"},
			{from: at(5, 0), to: at(6, 10), kind: "work", agent: "codex"},
			{from: at(6, 10), to: at(6, 30), kind: "check", agent: "claude"},
		],
	},
	{
		id: "SHOP-56",
		get title() { return t("Merge duplicate customers"); },
		end: "question",
		blocks: [{from: at(4, 0), to: at(4, 40), kind: "work", agent: "claude"}],
	},
];

const events: {minute: number; agent: Agent; text: string}[] = [
	{minute: at(23, 5), agent: "claude", get text() { return t("Claude takes SHOP-51, the first issue of the chain."); }},
	{minute: at(23, 20), agent: "claude", get text() { return t("Claude starts Blender for GAME-12 in a heavy slot."); }},
	{minute: at(0, 30), agent: "codex", get text() { return t("SHOP-51 passed its evaluation, so Codex starts SHOP-52."); }},
	{minute: at(2, 20), agent: "antigravity", get text() { return t("SHOP-52 is done. Antigravity writes the docs in SHOP-53."); }},
	{minute: at(3, 0), agent: "codex", get text() { return t("Codex has used up its subscription limit. SHOP-55 waits for the reset."); }},
	{minute: at(3, 40), agent: "claude", get text() { return t("The flyover is attached to GAME-12, ready for review."); }},
	{minute: at(4, 40), agent: "claude", get text() { return t("Claude asks in SHOP-56: which of the two emails should stay?"); }},
	{minute: at(5, 0), agent: "codex", get text() { return t("The limit has reset. Codex goes on in the same session."); }},
	{minute: at(6, 30), agent: "claude", get text() { return t("SHOP-55 passed its evaluation. The queue is empty."); }},
];

const ends = {get done() { return t("Done"); }, get review() { return t("For review"); }, get question() { return t("Asks you"); }};
const finish = (blocks: Block[]) => blocks[blocks.length - 1].to;

/** Minutes of the night in a second: it goes by in ten seconds. */
const SPEED = 52;
/** The first three issues are a chain: each one waits for the one before it. */
const CHAIN = 3;

export function NightShift() {
	const root = useRef<HTMLElement>(null);
	const board = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const scene = useRef<HTMLDivElement>(null);
	const range = useRef<HTMLInputElement>(null);
	const sky = useRef<ReturnType<typeof createSky>>(undefined);
	const clockwork = useRef({ahead: 0, paint: 0});
	const motion = useAtmosphereMotion();
	const [now, setNow] = useState(END);
	const [playing, setPlaying] = useState(false);
	const [held, setHeld] = useState(false);

	useEntrance(
		board,
		() => setNow(START),
		() => {
			setNow(START);
			setPlaying(true);
		}
	);

	const over = now >= END;
	const running = playing && motion === "run" && !over;
	useEffect(() => {
		const view = canvas.current!;
		sky.current = createSky(view, scene.current!, [...root.current!.querySelectorAll("[data-calm], [data-title]")]);
		const observer = new ResizeObserver(() => sky.current!(Number(range.current!.value), 0));
		observer.observe(view);
		return () => observer.disconnect();
	}, []);
	useEffect(() => sky.current!(now, 0), [now]);
	useLoop(root, dt => {
		const work = clockwork.current;
		work.ahead += dt;
		work.paint += dt;
		if (running && work.ahead > 0.045) {
			setNow(Math.min(END, now + work.ahead * SPEED));
			work.ahead = 0;
		} else if (!running) work.ahead = 0;
		if (work.paint > 0.14) {
			sky.current!(now, work.paint);
			work.paint = 0;
		}
	});

	const setTime = (minute: number) => {
		setPlaying(false);
		setNow(minute);
	};
	const drag = (event: PointerEvent<HTMLDivElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		setTime(Math.round(mix(START, END, clamp((event.clientX - box.left - 60) / (box.width - 120))) / 5) * 5);
	};
	const log = events.filter(event => event.minute <= now).slice(-4);
	const count = (end: keyof typeof ends) => rows.filter(row => row.end === end && finish(row.blocks) <= now).length;
	const working = rows.filter(row => row.blocks.some(block => block.kind !== "away" && block.from <= now && now < block.to)).length;
	const kinds = {work: t("works on the issue"), check: t("evaluates the result"), away: t("waits for its limit")};

	return (
		<section ref={root} {...atmosphereInkSurfaceProps(`${landing.section} ${styles.night}`)} id="night" aria-labelledby="night-title">
			<canvas ref={canvas} className={styles.sky} aria-hidden="true" />
			<div data-calm="">
				<Head
					id="night-title"
					title={t("The night shift")}
					lead={t("Line up a chain of issues in the evening. Each one starts when the issue it waits for is done. In the morning you read the results and answer the questions.")}
				/>
			</div>
			<div className={styles.watch}>
				<output>{clock(now)}</output>
				<div>
					<button
						type="button"
						{...atmosphereCastProps("ink", {radius: 12})}
						disabled={motion !== "run"}
						onClick={() => {
							if (over) setNow(START);
							setPlaying(!running);
						}}
					>
						{running ? t("Pause the night") : over ? t("Replay the night") : t("Play the night")}
					</button>
					<dl className={styles.counts} data-calm="">
						{[
							[t("Working"), working],
							[t("Done"), count("done")],
							[t("For you"), count("review") + count("question")],
						].map(([name, value]) => (
							<div key={name}>
								<dt>{name}</dt>
								<dd>{value}</dd>
							</div>
						))}
					</dl>
				</div>
			</div>
			<div ref={board} className={styles.board}>
				{rows.map((row, line) => (
					<div className={styles.row} data-chain={line < CHAIN || undefined} key={row.id}>
						<p data-calm="">
							<span>{row.id}</span>
							{row.title}
						</p>
						<div className={styles.track}>
							{row.blocks.map((block, index) => {
								const next = row.blocks[index + 1];
								const on = now > block.from;
								const place = {left: `${share(block.from)}%`, width: `${share(clamp(now, block.from, block.to)) - share(block.from)}%`};
								const title = `${names[block.agent]}, ${clock(block.from)}–${clock(block.to)}: ${kinds[block.kind]}`;
								return block.kind === "away" ? (
									<i key={block.from} hidden={!on} title={title} style={place} />
								) : (
									<span
										key={block.from}
										{...atmosphereCastProps(on && (block.kind === "work" ? "foil" : "ink"), {group: line < CHAIN ? "chain" : row.id, radius: 12})}
										className={styles.block}
										data-reach={next ? (next.kind === "away" ? undefined : "next") : line < CHAIN - 1 ? "down" : undefined}
										data-walk={(running && now < block.to) || undefined}
										hidden={!on}
										title={title}
										style={place}
									>
										<Soul mark={block.agent} />
									</span>
								);
							})}
							<strong hidden={finish(row.blocks) > now} style={{left: `${share(finish(row.blocks))}%`}}>
								{ends[row.end]}
							</strong>
						</div>
					</div>
				))}
				<div className={styles.axis} aria-hidden="true">
					{[23, 26, 29, 32].map(hour => (
						<span key={hour}>{clock(hour * 60)}</span>
					))}
				</div>
				<ul className={styles.legend} data-calm="">
					<li>
						<i {...atmosphereCastProps("foil", {plain: true, radius: 8})} />
						{t("Works on the issue")}
					</li>
					<li>
						<i {...atmosphereCastProps("ink", {plain: true, radius: 8})} />
						{t("Evaluates the result")}
					</li>
					<li>
						<i className={styles.dots} />
						{t("Waits for a subscription limit")}
					</li>
				</ul>
			</div>
			<AtmosphereWindow title={t("night log")} titleAside={clock(now)} {...atmosphereCastProps("paper", {radius: 8})} className={styles.logbook}>
				<ol className={styles.log}>
					{log.map((event, index) => (
						<li key={event.minute}>
							<time>{clock(event.minute)}</time>
							<AgentMark mark={event.agent} />
							<span>
								<Typed text={event.text} play={running && index === log.length - 1} />
							</span>
						</li>
					))}
				</ol>
			</AtmosphereWindow>
			<div
				ref={scene}
				className={styles.scene}
				data-held={held || undefined}
				onPointerDown={event => {
					if (!event.isPrimary || event.button !== 0) return;
					event.currentTarget.setPointerCapture(event.pointerId);
					setHeld(true);
					drag(event);
				}}
				onPointerMove={event => held && drag(event)}
				onLostPointerCapture={() => setHeld(false)}
			>
				<p>{t("Drag the moon.")}</p>
				<div className={styles.gang} data-out={now >= END - 40 || undefined} aria-hidden="true">
					{(["claude", "codex", "antigravity"] as const).map(mark => (
						<Soul key={mark} mark={mark} size={48} />
					))}
				</div>
				<input
					ref={range}
					type="range"
					min={START}
					max={END}
					step={5}
					value={now}
					aria-label={t("Time of the night")}
					aria-valuetext={clock(now)}
					onChange={event => setTime(Number(event.target.value))}
				/>
			</div>
		</section>
	);
}
