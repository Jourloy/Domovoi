"use client";

import {useEffect, useRef, useState} from "react";
import {PauseIcon, PlayIcon, RotateCcwIcon} from "lucide-react";
import {useAtmosphereMotion} from "@jourloy/00/components";
import {atmosphereDropGroupProps, atmosphereDropProps, atmosphereSkyProps} from "@jourloy/00/components/AtmosphereMerge";
import {t} from "@/lib/language";
import {AgentMark, type marks} from "./agent-mark";
import landing from "./landing.module.css";
import styles from "./landing-night.module.css";

type Agent = keyof typeof marks;
type Block = {from: number; to: number; kind: "work" | "check" | "away"; agent: Agent};

const names: Record<Agent, string> = {get claude() { return t("Claude"); }, codex: "Codex", antigravity: "Antigravity"};

/** Minutes since the midnight before the night: 23:00 to 08:00. */
const START = 23 * 60;
const END = 32 * 60;
const at = (hours: number, minutes: number) => (hours < 12 ? hours + 24 : hours) * 60 + minutes;
const clock = (minute: number) =>
	`${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const share = (minute: number) => `${((minute - START) / (END - START)) * 100}%`;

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

/** Who works on an issue is the colour of the drop; a drop of the evaluator is white. */
export const tones = {claude: "pink", codex: "lilac", antigravity: "blue"} as const;

/** The night goes by in twelve seconds. */
const STEP = 5;
const TICK = 110;

export function NightShift() {
	const root = useRef<HTMLDivElement>(null);
	const motion = useAtmosphereMotion();
	const [now, setNow] = useState(END);
	const [playing, setPlaying] = useState(false);
	const touched = useRef(false);

	// The night is whole in the HTML. Before the reader comes to it, it is set back to the evening and plays once.
	useEffect(() => {
		if (motion !== "run") return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (touched.current) return;
				if (entry.intersectionRatio >= 0.35) {
					touched.current = true;
					setNow(START);
					setPlaying(true);
				} else if (!entry.isIntersecting) setNow(START);
			},
			{threshold: [0, 0.35]}
		);
		observer.observe(root.current!);
		return () => {
			observer.disconnect();
			if (!touched.current) setNow(END);
		};
	}, [motion]);

	const running = playing && motion === "run" && now < END;
	useEffect(() => {
		if (!running) return;
		const timer = window.setInterval(() => {
			if (!document.hidden) setNow(minute => Math.min(END, minute + STEP));
		}, TICK);
		return () => window.clearInterval(timer);
	}, [running]);

	const toggle = () => {
		touched.current = true;
		if (now >= END) setNow(START);
		setPlaying(!running);
	};
	const over = now >= END;
	const label = running ? t("Pause the night") : over ? t("Replay the night") : t("Play the night");
	const Icon = running ? PauseIcon : over ? RotateCcwIcon : PlayIcon;
	const log = events.filter(event => event.minute <= now).slice(-3);
	const count = (end: keyof typeof ends) => rows.filter(row => row.end === end && finish(row.blocks) <= now).length;
	const working = rows.filter(row => row.blocks.some(b => b.kind !== "away" && b.from <= now && now < b.to)).length;

	return (
		<section {...atmosphereSkyProps("night", 0.08)} className={landing.section} id="night" aria-labelledby="night-title">
			<div className={landing.head}>
				<h2 className={landing.title} id="night-title">
					{t("The night shift")}
				</h2>
				<p className={landing.lead}>
					{t("Line up a chain of issues in the evening. Each one starts when the issue it waits for is done. In the morning you read the results and answer the questions.")}
				</p>
			</div>
			<div ref={root} {...atmosphereDropGroupProps(46)} className={styles.board}>
				{rows.map(row => (
					<div className={styles.row} key={row.id}>
						<p>
							<span>{row.id}</span>
							{row.title}
						</p>
						<div className={styles.track}>
							{row.blocks.map(block => {
								const place = {
									left: share(block.from),
									width: `calc(${((Math.min(now, block.to) - block.from) / (END - START)) * 100}% + 4px)`,
								};
								const title = `${names[block.agent]}, ${clock(block.from)}–${clock(block.to)}: ${
									{work: t("works on the issue"), check: t("evaluates the result"), away: t("waits for its limit")}[block.kind]
								}`;
								return block.kind === "away" ? (
									<i key={block.from} className={styles.away} hidden={now <= block.from} title={title} style={place} />
								) : (
									<span
										key={block.from}
										{...atmosphereDropProps(block.kind === "work" ? tones[block.agent] : "sheet")}
										className={styles.block}
										hidden={now <= block.from}
										title={title}
										style={place}
									>
										<AgentMark mark={block.agent} />
									</span>
								);
							})}
							<strong className={styles.end} hidden={finish(row.blocks) > now} style={{left: share(finish(row.blocks))}}>
								{ends[row.end]}
							</strong>
						</div>
					</div>
				))}
				<div className={styles.axis} aria-hidden="true">
					{[23, 25, 27, 29, 31].map(hour => (
						<span key={hour} style={{left: share(hour * 60)}}>
							{clock(hour * 60)}
						</span>
					))}
				</div>
			</div>
			<div className={styles.controls}>
				<span {...atmosphereDropGroupProps(26)}>
					<button
						type="button"
						{...atmosphereDropProps("yellow")}
						className={landing.round}
						aria-label={label}
						title={label}
						onClick={toggle}
						disabled={motion === "paused"}
					>
						<Icon size={18} aria-hidden="true" />
					</button>
				</span>
				<output className={styles.clock}>{clock(now)}</output>
				<input
					type="range"
					min={START}
					max={END}
					step={STEP}
					value={now}
					aria-label={t("Time of the night")}
					aria-valuetext={clock(now)}
					onChange={event => {
						touched.current = true;
						setPlaying(false);
						setNow(Number(event.target.value));
					}}
				/>
				<dl className={styles.counts}>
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
			<ol className={styles.log}>
				{log.map(event => (
					<li key={event.minute}>
						<time>{clock(event.minute)}</time>
						<AgentMark mark={event.agent} />
						<span>{event.text}</span>
					</li>
				))}
			</ol>
			<ul className={styles.legend}>
				<li data-kind="work">{t("Works on the issue")}</li>
				<li data-kind="check">{t("Evaluates the result")}</li>
				<li data-kind="away">{t("Waits for a subscription limit")}</li>
			</ul>
		</section>
	);
}
