import {useEffect, useRef, useState} from "react";
import {ArrowLeftIcon, ArrowRightIcon} from "lucide-react";
import {useAtmosphereMotion} from "@jourloy/00/components";
import {AtmosphereNote} from "@jourloy/00/components/AtmosphereShift";
import {AgentMark, type marks} from "./agent-mark";
import {AgentSticker, FlipThrough, SmileSticker} from "./landing-art";
import styles from "./folder.module.css";

type Issue = {id: string; title: string; body: string; agent: string; mark: keyof typeof marks};

function Sheet({issue, leaving = false}: {issue: Issue; leaving?: boolean}) {
	return (
		<article
			className={styles.ticket}
			aria-hidden={leaving || undefined}
			data-leaving={leaving || undefined}
		>
			<span className={styles.tape} />
			<div className={styles.ref}>
				<b>{issue.id}</b>Sample issue
			</div>
			<h2>{issue.title}</h2>
			<p>{issue.body}</p>
			<strong>
				<AgentMark mark={issue.mark} />
				{issue.agent}
			</strong>
		</article>
	);
}

export function IssueFolder({
	issues,
	selected,
	onSelect,
}: {
	issues: readonly Issue[];
	selected: number;
	onSelect: (index: number) => void;
}) {
	const desk = useRef<HTMLDivElement>(null);
	const drag = useRef({x: 0, dx: 0});
	const [leaving, setLeaving] = useState<Issue | null>(null);
	const motion = useAtmosphereMotion(desk);
	const issue = issues[selected];
	useEffect(() => {
		const node = desk.current;
		if (!node || motion !== "run") return;
		let visible = false;
		function follow(e: PointerEvent) {
			if (e.pointerType !== "mouse" || !node) return;
			const r = node.getBoundingClientRect();
			const dx = (e.clientX - r.left) / r.width,
				dy = (e.clientY - r.top) / r.height;
			const pixel = (v: number) => Math.round(Math.max(-1, Math.min(1, v / 100)));
			node.style.setProperty("--eye-x", pixel((dx - 0.87) * r.width) + "px");
			node.style.setProperty("--eye-y", pixel((dy - 0.17) * r.height) + "px");
			const near = Math.max(
				0,
				Math.min(1, (0.72 - Math.max(Math.abs(dx - 0.5), Math.abs(dy - 0.5))) * 5)
			);
			node.style.setProperty("--dx", near * (dx - 0.5) * 13 + "px");
			node.style.setProperty("--dy", near * (dy - 0.5) * 12 + "px");
		}
		function update() {
			const active = visible && !document.hidden;
			node!.dataset.a00Loop = active ? "running" : "paused";
			if (active) document.addEventListener("pointermove", follow);
			else document.removeEventListener("pointermove", follow);
		}
		const observer = new IntersectionObserver(([entry]) => {
			visible = entry.isIntersecting;
			update();
		});
		observer.observe(node);
		document.addEventListener("visibilitychange", update);
		return () => {
			observer.disconnect();
			document.removeEventListener("visibilitychange", update);
			document.removeEventListener("pointermove", follow);
			delete node.dataset.a00Loop;
			for (const key of ["--dx", "--dy", "--eye-x", "--eye-y"]) node.style.removeProperty(key);
		};
	}, [motion]);
	function flip(direction: number, dx = 0) {
		const node = desk.current!;
		node.style.setProperty("--direction", String(direction));
		node.style.setProperty("--from", dx + "px");
		setLeaving(motion === "run" ? issue : null);
		onSelect((selected + issues.length + direction) % issues.length);
	}
	return (
		<div
			className={styles.desk}
			ref={desk}
			role="group"
			aria-label="Sample issues"
			onKeyDown={e => {
				if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
					e.preventDefault();
					flip(e.key === "ArrowLeft" ? -1 : 1);
				}
			}}
		>
			<div className={styles.dotted} />
			<div className={styles.folder} />
			<div className={styles.extra} />
			<div
				aria-live="polite"
				aria-atomic="true"
				className={styles.stack}
				onAnimationEnd={e => {
					if (e.target instanceof HTMLElement && e.target.dataset.leaving) setLeaving(null);
				}}
			>
				<Sheet key={issue.id} issue={issue} />
				{motion === "run" && leaving && leaving !== issue && (
					<Sheet key={"old-" + leaving.id} issue={leaving} leaving />
				)}
			</div>
			<button
				className={styles.sheet}
				type="button"
				aria-label="Flip to the next issue"
				title="Click or swipe to flip"
				onPointerDown={e => {
					if (!e.isPrimary || e.button !== 0) return;
					drag.current = {x: e.clientX, dx: 0};
					e.currentTarget.setPointerCapture(e.pointerId);
				}}
				onPointerMove={e => {
					if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
					const dx = Math.max(-90, Math.min(90, e.clientX - drag.current.x));
					if (Math.abs(dx) < 7 && !drag.current.dx) return;
					drag.current.dx = dx;
					if (motion === "run") {
						desk.current!.style.setProperty("--drag", dx + "px");
						desk.current!.style.setProperty("--angle", dx * 0.07 + "deg");
					}
				}}
				onLostPointerCapture={() => {
					desk.current!.style.removeProperty("--drag");
					desk.current!.style.removeProperty("--angle");
				}}
				onPointerUp={e => {
					if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
					const {dx} = drag.current;
					if (Math.abs(dx) > 29) flip(-Math.sign(dx), dx);
				}}
				onClick={e => {
					if (!drag.current.dx || e.detail === 0) flip(1);
				}}
			/>
			<div className={styles.pocket}>
				<div className={styles.texture} />
				<div className={styles.stamp} aria-hidden="true">
					<i />
					Local agents
				</div>
				<div className={styles.stackNav}>
					<span>
						{selected + 1} / {issues.length}
					</span>
					<button type="button" aria-label="Previous sample issue" onClick={() => flip(-1)}>
						<ArrowLeftIcon aria-hidden="true" />
					</button>
					<button type="button" aria-label="Next sample issue" onClick={() => flip(1)}>
						<ArrowRightIcon aria-hidden="true" />
					</button>
				</div>
			</div>
			<AgentSticker mark={issue.mark} onClick={() => flip(1)} />
			<SmileSticker />
			<AtmosphereNote className={styles.handnote} aria-hidden="true">
				<FlipThrough />
				<svg viewBox="0 0 104 56">
					<path
						d="M2 42Q74 60 94 7M74 20L95 6L99 28"
						fill="none"
						stroke="currentColor"
						strokeWidth="3.5"
						strokeLinecap="round"
					/>
				</svg>
			</AtmosphereNote>
		</div>
	);
}
