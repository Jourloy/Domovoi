"use client";

import {useEffect, useRef, useState, type CSSProperties} from "react";
import {PauseIcon, PlayIcon, RotateCcwIcon} from "lucide-react";
import {useAtmosphereMotion} from "@jourloy/00/components";
import {AtmospherePanel} from "@jourloy/00/components/AtmospherePanel";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {AgentMark, Cells, type marks} from "./agent-mark";
import landing from "./landing.module.css";
import styles from "./landing-night.module.css";

type Agent = keyof typeof marks;
type Block = {from: number; to: number; kind: "work" | "check" | "away"; agent: Agent};

const names: Record<Agent, string> = {claude: "Claude", codex: "Codex", antigravity: "Antigravity"};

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
		title: "Add refunds to the API",
		end: "done",
		blocks: [
			{from: at(23, 5), to: at(0, 10), kind: "work", agent: "claude"},
			{from: at(0, 10), to: at(0, 30), kind: "check", agent: "codex"},
		],
	},
	{
		id: "SHOP-52",
		title: "Show refunds in the admin",
		end: "done",
		blocks: [
			{from: at(0, 30), to: at(2, 0), kind: "work", agent: "codex"},
			{from: at(2, 0), to: at(2, 20), kind: "check", agent: "claude"},
		],
	},
	{
		id: "SHOP-53",
		title: "Document refunds",
		end: "done",
		blocks: [
			{from: at(2, 20), to: at(3, 5), kind: "work", agent: "antigravity"},
			{from: at(3, 5), to: at(3, 20), kind: "check", agent: "claude"},
		],
	},
	{
		id: "GAME-12",
		title: "Render the harbour flyover",
		end: "review",
		blocks: [{from: at(23, 20), to: at(3, 40), kind: "work", agent: "claude"}],
	},
	{
		id: "SHOP-55",
		title: "Upgrade the test runner",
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
		title: "Merge duplicate customers",
		end: "question",
		blocks: [{from: at(4, 0), to: at(4, 40), kind: "work", agent: "claude"}],
	},
];

const events: {minute: number; agent: Agent; text: string}[] = [
	{minute: at(23, 5), agent: "claude", text: "Claude takes SHOP-51, the first issue of the chain."},
	{minute: at(23, 20), agent: "claude", text: "Claude starts Blender for GAME-12 in a heavy slot."},
	{minute: at(0, 30), agent: "codex", text: "SHOP-51 passed its evaluation, so Codex starts SHOP-52."},
	{minute: at(2, 20), agent: "antigravity", text: "SHOP-52 is done. Antigravity writes the docs in SHOP-53."},
	{minute: at(3, 0), agent: "codex", text: "Codex has used up its subscription limit. SHOP-55 waits for the reset."},
	{minute: at(3, 40), agent: "claude", text: "The flyover is attached to GAME-12, ready for review."},
	{minute: at(4, 40), agent: "claude", text: "Claude asks in SHOP-56: which of the two emails should stay?"},
	{minute: at(5, 0), agent: "codex", text: "The limit has reset. Codex goes on in the same session."},
	{minute: at(6, 30), agent: "claude", text: "SHOP-55 passed its evaluation. The queue is empty."},
];

const ends = {done: "Done", review: "For review", question: "Asks you"};
const finish = (blocks: Block[]) => blocks[blocks.length - 1].to;

const moon = ["...www..", ".www....", "www.....", "www.....", "www.....", "wwww...w", ".wwwwww.", "..wwww.."];
const sun = ["...s..s...", ".s......s.", "...ssss...", "s.ssssss..", "..ssssss.s", "..ssssss..", "s.ssssss..", "...ssss..s", ".s......s.", "...s..s..."];
const house = [
	".........rr.........",
	".......rrrrrr..rr...",
	".....rrrrrrrrrrrr...",
	"...rrrrrrrrrrrrrr...",
	".rrrrrrrrrrrrrrrrrr.",
	"rrrrrrrrrrrrrrrrrrrr",
	"..hhhhhhhhhhhhhhhh..",
	"..hhyyyhhhhhhyyyhh..",
	"..hhyyyhhddhhyyyhh..",
	"..hhyyyhhddhhyyyhh..",
	"..hhhhhhhddhhhhhhh..",
	"..hhhhhhhddhhhhhhh..",
];
const stars = [[6, 30], [14, 62], [23, 22], [31, 48], [40, 16], [47, 66], [56, 34], [64, 14], [71, 54], [79, 28], [88, 60], [95, 20]];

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
	const label = running ? "Pause the night" : over ? "Replay the night" : "Play the night";
	const Icon = running ? PauseIcon : over ? RotateCcwIcon : PlayIcon;
	const log = events.filter(event => event.minute <= now).slice(-3);
	const count = (end: keyof typeof ends) => rows.filter(row => row.end === end && finish(row.blocks) <= now).length;
	const working = rows.filter(row => row.blocks.some(b => b.kind !== "away" && b.from <= now && now < b.to)).length;

	return (
		<AtmospherePanel id="night" aria-labelledby="night-title" tone="ink" padding="none" className={styles.panel}>
			<div className={landing.wrap}>
				<div className={styles.head}>
					<h2 id="night-title">
						The night <br />
						shift
					</h2>
					<p>
						Line up a chain of issues in the evening. Each one starts when the issue it waits for is done. In
						the morning you read the results and answer the questions.
					</p>
				</div>
				<div ref={root}>
					<AtmosphereWindow
						path={["Domovoi", "Tonight"]}
						titleAside="Sample night"
						className={styles.window}
					>
						<div
							className={styles.sky}
							style={{"--night": (now - START) / (END - START)} as CSSProperties}
							aria-hidden="true"
						>
							{stars.map(([x, y]) => (
								<i key={x} style={{left: `${x}%`, top: `${y}%`}} />
							))}
							<svg className={over ? styles.sun : styles.moon} viewBox={over ? "0 0 10 10" : "0 0 8 8"} shapeRendering="crispEdges">
								<Cells rows={over ? sun : moon} colors={{w: "#fff6c9", s: "#ffdf54"}} />
							</svg>
							<svg className={styles.house} viewBox="0 0 20 12" shapeRendering="crispEdges">
								<Cells
									rows={house}
									colors={{r: "#4b57c9", h: "#8f97dd", y: over ? "#dfe2f7" : "#ffdf54", d: "#23275c"}}
								/>
							</svg>
						</div>
						<div className={styles.chart}>
							{rows.map(row => {
								const finished = finish(row.blocks) <= now;
								return (
									<div className={styles.row} key={row.id}>
										<p className={styles.issue}>
											<span>{row.id}</span>
											{row.title}
										</p>
										<div className={styles.track}>
											{row.blocks.map(block => (
												<span
													key={block.from}
													className={styles.block}
													data-kind={block.kind}
													data-live={(block.from <= now && now < block.to) || undefined}
													hidden={now <= block.from}
													title={`${names[block.agent]}, ${clock(block.from)}–${clock(block.to)}: ${
														{work: "works on the issue", check: "evaluates the result", away: "waits for its limit"}[block.kind]
													}`}
													style={{
														left: share(block.from),
														width: `${((Math.min(now, block.to) - block.from) / (END - START)) * 100}%`,
													}}
												>
													{block.kind === "away" ? null : <AgentMark mark={block.agent} />}
												</span>
											))}
											<span
												className={styles.end}
												data-end={row.end}
												hidden={!finished}
												style={{left: share(finish(row.blocks))}}
											>
												{ends[row.end]}
											</span>
										</div>
									</div>
								);
							})}
							<div className={styles.axis}>
								<div className={styles.track}>
									{[23, 25, 27, 29, 31].map(hour => (
										<span key={hour} style={{left: share(hour * 60)}}>
											{clock(hour * 60)}
										</span>
									))}
									<span className={styles.now} style={{left: share(now)}} aria-hidden="true" />
								</div>
							</div>
						</div>
						<div className={styles.controls}>
							<button type="button" className={landing.pause} aria-label={label} title={label} onClick={toggle} disabled={motion === "paused"}>
								<Icon size={16} aria-hidden="true" />
							</button>
							<output className={styles.clock}>{clock(now)}</output>
							<input
								type="range"
								min={START}
								max={END}
								step={STEP}
								value={now}
								aria-label="Time of the night"
								aria-valuetext={clock(now)}
								onChange={event => {
									touched.current = true;
									setPlaying(false);
									setNow(Number(event.target.value));
								}}
							/>
							<dl className={styles.counts}>
								{[
									["Working", working],
									["Done", count("done")],
									["For you", count("review") + count("question")],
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
					</AtmosphereWindow>
				</div>
				<ul className={styles.legend}>
					<li data-kind="work">Works on the issue</li>
					<li data-kind="check">Evaluates the result</li>
					<li data-kind="away">Waits for a subscription limit</li>
				</ul>
			</div>
		</AtmospherePanel>
	);
}
