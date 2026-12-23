"use client";

import {useEffect, useRef, useState, type PointerEvent} from "react";
import {useAtmosphereMotion} from "@jourloy/00/components";
import {atmosphereDropGroupProps, atmosphereDropProps} from "@jourloy/00/components/AtmosphereMerge";
import {AgentMark} from "./agent-mark";
import styles from "./landing-hero.module.css";

const issues = [
	{
		id: "DOM-42",
		title: "Fix duplicate receipts",
		body: "Send one receipt per payment, even after a retry.",
		reply: "Checkout and the payment webhook both sent receipts. Now only the webhook sends one. I added a test for retries.",
		result: "In Review",
		tone: "green",
	},
	{
		id: "DOM-41",
		title: "Filter reports by date",
		body: "Filter orders by date across time zones.",
		reply: "Should the date range use the viewer’s time zone or the store’s? The same order can fall on different days.",
		result: "Waiting for your answer",
		tone: "pink",
	},
	{
		id: "DOM-39",
		title: "Export orders as CSV",
		body: "Keep names with commas in one CSV column.",
		reply: "I tested an order with a comma in the customer’s name. The export now quotes that field, so the columns line up.",
		result: "In Review",
		tone: "green",
	},
] as const;

const crew = [
	{mark: "claude", name: "Claude"},
	{mark: "codex", name: "Codex"},
	{mark: "antigravity", name: "Antigravity"},
] as const;

/** Who works on each issue: an index in `crew`. */
type Work = ({agent: number; done: boolean} | null)[];

/** The reader gives an issue to an agent: the two drops become one. By dragging, or by a press. */
export function AssignStage() {
	const motion = useAtmosphereMotion();
	const [work, setWork] = useState<Work>([null, null, null]);
	const [drag, setDrag] = useState<{agent: number; x: number; y: number} | null>(null);
	const cards = useRef<(HTMLLIElement | null)[]>([]);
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

	// The first pair joins by itself, to show what the scene is about.
	useEffect(() => {
		const timer = window.setTimeout(() => {
			if (!touched.current) setWork([{agent: 0, done: false}, null, null]);
		}, 1200);
		return () => window.clearTimeout(timer);
	}, []);

	const busy = work.some(entry => entry && !entry.done);
	useEffect(() => {
		if (!busy) return;
		const timer = window.setTimeout(
			() => setWork(old => old.map(entry => entry && {...entry, done: true})),
			motion === "run" ? 1500 : 0
		);
		return () => window.clearTimeout(timer);
	}, [busy, work, motion]);

	const move = (agent: number, event: PointerEvent) => {
		const from = start.current;
		if (!from) return;
		const x = event.clientX - from.x;
		const y = event.clientY - from.y;
		if (!from.moved && Math.hypot(x, y) < 6) return;
		from.moved = touched.current = true;
		setDrag({agent, x, y});
	};
	const drop = (agent: number, event: PointerEvent) => {
		if (!start.current?.moved) return;
		const hit = cards.current.findIndex(card => {
			const box = card!.getBoundingClientRect();
			return event.clientX > box.left - 24 && event.clientX < box.right + 24 && event.clientY > box.top - 24 && event.clientY < box.bottom + 24;
		});
		setDrag(null);
		assign(agent, hit < 0 ? null : hit);
	};
	const press = (agent: number, at: number) => {
		const dragged = start.current?.moved;
		start.current = null;
		if (dragged) return;
		if (at >= 0) return assign(agent, null);
		assign(agent, [agent, 0, 1, 2].find(issue => !work[issue]) ?? null);
	};

	return (
		<>
			<div {...atmosphereDropGroupProps(54)} className={styles.stage}>
				<ul>
					{issues.map((issue, index) => {
						const entry = work[index];
						const state = !entry ? "Todo" : entry.done ? issue.result : "In Progress";
						return (
							<li
								key={issue.id}
								ref={node => {
									cards.current[index] = node;
								}}
								{...atmosphereDropProps(entry?.done ? issue.tone : "sheet")}
								className={styles.issue}
							>
								<div className={styles.bar}>
									<span>{issue.id}</span>
									<span>{state}</span>
								</div>
								<h2>{issue.title}</h2>
								<p aria-live="polite">
									{!entry ? issue.body : entry.done ? issue.reply : `You moved the issue to ${crew[entry.agent].name}.`}
								</p>
							</li>
						);
					})}
				</ul>
				{crew.map(({mark, name}, agent) => {
					const at = work.findIndex(entry => entry?.agent === agent);
					const held = drag?.agent === agent;
					return (
						<button
							key={mark}
							type="button"
							{...atmosphereDropProps("yellow", held ? "held" : undefined)}
							className={styles.agent}
							data-home={agent}
							data-issue={at < 0 ? undefined : at}
							aria-label={at < 0 ? `Give an issue to ${name}` : `Take ${issues[at].id} back from ${name}`}
							title={name}
							style={held ? {transform: `translate(${drag.x}px, ${drag.y}px)`} : undefined}
							onPointerDown={event => {
								if (!event.isPrimary || event.button !== 0) return;
								event.currentTarget.setPointerCapture(event.pointerId);
								start.current = {x: event.clientX, y: event.clientY, moved: false};
							}}
							onPointerMove={event => move(agent, event)}
							onPointerUp={event => drop(agent, event)}
							onPointerCancel={() => {
								start.current = null;
								setDrag(null);
							}}
							onClick={() => press(agent, at)}
						>
							<AgentMark mark={mark} />
						</button>
					);
				})}
			</div>
			<p className={styles.hint}>Drop an agent on an issue, or press it.</p>
		</>
	);
}
