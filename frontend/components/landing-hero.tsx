"use client";

import {useEffect, useRef, useState, type CSSProperties, type PointerEvent} from "react";
import {useAtmosphereMotion} from "@jourloy/00/components";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {t} from "@/lib/language";
import {hop, useLoop, useStill} from "./landing-motion";
import {Soul} from "./landing-soul";
import {Typed} from "./landing-typed";
import landing from "./landing.module.css";
import styles from "./landing-hero.module.css";

const issues = [
	{
		id: "DOM-42",
		get title() { return t("Fix duplicate receipts"); },
		get body() { return t("Send one receipt per payment, even after a retry."); },
		get reply() { return t("Checkout and the payment webhook both sent receipts. Now only the webhook sends one. I added a test for retries."); },
		get result() { return t("In Review"); },
	},
	{
		id: "DOM-41",
		get title() { return t("Filter reports by date"); },
		get body() { return t("Filter orders by date across time zones."); },
		get reply() { return t("Should the date range use the viewer’s time zone or the store’s? The same order can fall on different days."); },
		get result() { return t("Waiting for your answer"); },
	},
	{
		id: "DOM-39",
		get title() { return t("Export orders as CSV"); },
		get body() { return t("Keep names with commas in one CSV column."); },
		get reply() { return t("I tested an order with a comma in the customer’s name. The export now quotes that field, so the columns line up."); },
		get result() { return t("In Review"); },
	},
] as const;

const crew = [
	{mark: "claude", get name() { return t("Claude"); }},
	{mark: "codex", name: "Codex"},
	{mark: "antigravity", name: "Antigravity"},
] as const;

/** Who works on each issue: an index in `crew`. */
type Work = ({agent: number; done: boolean} | null)[];
type Pair = [x: number, y: number];
/** Where an agent is, counted from its place next to the heading; `held` is where the reader drags it. */
type Body = {at: Pair; speed: Pair; held: Pair | null};

/** The width of a line in letters, for the size of the heading: a character of Chinese is as wide as two. */
const letters = (line: string) => [...line].reduce((sum, letter) => sum + (letter > "\u2e80" ? 2 : 1), 0);

/** The reader gives an issue to an agent, and the agent grows into the window of that issue. By dragging, or by a press. */
export function AssignStage() {
	const motion = useAtmosphereMotion();
	const [work, setWork] = useState<Work>([null, null, null]);
	const root = useRef<HTMLDivElement>(null);
	const cards = useRef<(HTMLLIElement | null)[]>([]);
	const buttons = useRef<(HTMLButtonElement | null)[]>([]);
	const bodies = useRef<Body[]>(crew.map(() => ({at: [0, 0], speed: [0, 0], held: null})));
	const start = useRef<{x: number; y: number; moved: boolean} | null>(null);
	const touched = useRef(false);

	const assign = (agent: number, issue: number | null) => {
		touched.current = true;
		setWork(old =>
			old.map((entry, index) => {
				if (index === issue) return entry?.agent === agent ? entry : {agent, done: false};
				return entry?.agent === agent ? null : entry;
			})
		);
	};

	const place = (dt: number) =>
		bodies.current.forEach((body, agent) => {
			const button = buttons.current[agent]!;
			const issue = work.findIndex(entry => entry?.agent === agent);
			let to: Pair = [0, 0];
			if (body.held) to = body.held;
			else if (issue >= 0) {
				const home = button.parentElement!.getBoundingClientRect();
				const card = cards.current[issue]!.getBoundingClientRect();
				to = [card.right - 88 - home.left, card.bottom - 60 - home.top];
			}
			if (dt === Infinity) Object.assign(body, {at: to, speed: [0, 0]});
			else {
				const [pull, drag] = body.held ? [900, 60] : [150, 15];
				// Small steps: a stiff spring flies apart when one slow frame is taken at once.
				for (let n = 0; n < 8; n++)
					for (const i of [0, 1] as const) {
						body.speed[i] += (((to[i] - body.at[i]) * pull - body.speed[i] * drag) * dt) / 8;
						body.at[i] += (body.speed[i] * dt) / 8;
					}
			}
			const next = `translate(${body.at[0].toFixed(1)}px, ${body.at[1].toFixed(1)}px)`;
			if (button.style.transform !== next) button.style.transform = next;
		});
	useLoop(root, place);
	useStill(() => place(Infinity), work);

	// The first pair joins by itself, to show what the scene is about.
	useEffect(() => {
		const timer = window.setTimeout(() => {
			if (!touched.current) setWork([{agent: 0, done: false}, null, null]);
		}, 1400);
		return () => window.clearTimeout(timer);
	}, []);

	const busy = work.some(entry => entry && !entry.done);
	useEffect(() => {
		if (!busy) return;
		const timer = window.setTimeout(
			() => {
				if (motion === "run") for (const entry of work) if (entry && !entry.done) hop(buttons.current[entry.agent]?.firstElementChild);
				setWork(old => old.map(entry => entry && {...entry, done: true}));
			},
			motion === "run" ? 2200 : 0
		);
		return () => window.clearTimeout(timer);
	}, [busy, work, motion]);

	const move = (agent: number, event: PointerEvent) => {
		const from = start.current;
		if (!from) return;
		const x = event.clientX - from.x;
		const y = event.clientY - from.y;
		const body = bodies.current[agent];
		if (!from.moved && Math.hypot(x - body.at[0], y - body.at[1]) < 6) return;
		if (!from.moved) assign(agent, null);
		from.moved = true;
		body.held = [x, y];
		if (motion !== "run") place(Infinity);
	};
	const drop = (agent: number, event: PointerEvent) => {
		if (!start.current?.moved) return;
		const hit = cards.current.findIndex(card => {
			const box = card!.getBoundingClientRect();
			return event.clientX > box.left - 24 && event.clientX < box.right + 24 && event.clientY > box.top - 24 && event.clientY < box.bottom + 40;
		});
		bodies.current[agent].held = null;
		assign(agent, hit < 0 ? null : hit);
	};
	const press = (agent: number, at: number) => {
		const dragged = start.current?.moved;
		start.current = null;
		if (dragged) return;
		if (at >= 0) return assign(agent, null);
		assign(agent, [agent, 0, 1, 2].find(issue => !work[issue]) ?? null);
	};

	const [first, second] = [t("One backlog for"), t("people and agents")];
	return (
		<div ref={root}>
			<div className={styles.title} style={{"--letters": Math.max(letters(first), letters(second))} as CSSProperties}>
				<h1 id="landing-title">
					<span data-a00-glyph-quiet="">{first}</span>{" "}
					<span {...atmosphereCastProps("foil", {group: "hero", radius: 16, join: "sticky"})} className={styles.slab}>
						{second}
					</span>
				</h1>
				<div className={styles.crew}>
					{crew.map(({mark, name}, agent) => {
						const at = work.findIndex(entry => entry?.agent === agent);
						return (
							<span className={styles.nest} key={mark}>
								<span className={styles.shade}>
									<Soul mark={mark} size={64} />
								</span>
								<button
									ref={node => {
										buttons.current[agent] = node;
									}}
									type="button"
									{...atmosphereCastProps("foil", {group: "hero", radius: 36, join: "sticky", rigid: true})}
									className={styles.agent}
									aria-label={at < 0 ? t("Give an issue to {name}", {name}) : t("Take {id} back from {name}", {id: issues[at].id, name})}
									title={name}
									onPointerDown={event => {
										if (!event.isPrimary || event.button !== 0) return;
										event.currentTarget.setPointerCapture(event.pointerId);
										const [x, y] = bodies.current[agent].at;
										start.current = {x: event.clientX - x, y: event.clientY - y, moved: false};
										touched.current = true;
									}}
									onPointerMove={event => move(agent, event)}
									onPointerUp={event => drop(agent, event)}
									onPointerCancel={() => {
										start.current = null;
										bodies.current[agent].held = null;
										if (motion !== "run") place(Infinity);
									}}
									onClick={() => press(agent, at)}
								>
									<Soul mark={mark} size={64} />
								</button>
							</span>
						);
					})}
				</div>
			</div>
			<p className={`${landing.lead} ${styles.intro}`} data-a00-glyph-quiet="">
				{t("Assign an issue to Claude Code, Codex or Antigravity. They work in your local project folder and reply in the same thread.")}
			</p>
			<ul className={styles.windows}>
				{issues.map((issue, index) => {
					const entry = work[index];
					const running = entry && !entry.done;
					return (
						<li
							key={issue.id}
							ref={node => {
								cards.current[index] = node;
							}}
						>
							<AtmosphereWindow
								title={issue.id}
								titleAside={!entry ? t("Todo") : running ? t("In Progress") : issue.result}
								{...atmosphereCastProps(entry ? "foil" : "paper", {
									group: "hero",
									radius: 8,
									join: "sticky",
									share: running ? 0.16 : 1,
									from: [0.85, 0.95],
								})}
								className={styles.issue}
								data-busy={running || undefined}
							>
								<h2>{issue.title}</h2>
								<p aria-live="polite">
									<Typed text={!entry ? issue.body : running ? t("You moved the issue to {name}.", {name: crew[entry.agent].name}) : issue.reply} />
								</p>
							</AtmosphereWindow>
						</li>
					);
				})}
			</ul>
			<p className={styles.hint} data-a00-glyph-quiet="">
				{t("Drop an agent on an issue, or press it.")}
			</p>
		</div>
	);
}
