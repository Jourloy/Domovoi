import type {Priority, StatusType, User} from "@/lib/api";
import {initials, priorityNames, statusTypeNames, type StartedStep} from "@/lib/format";
import {agentMark, AgentMark} from "./agent-mark";
import {PersonMark} from "./person-mark";
import styles from "./icons.module.css";

/* The desktop app's small line mark, from desktop/build/brand/favicon-32.svg. */
export function ProductMark({size = 32, label}: {size?: 16 | 24 | 32 | 48 | 64; label?: string}) {
	return (
		<svg
			className={styles.mark}
			width={size}
			height={size}
			viewBox={size === 16 ? "-0.5 -0.5 33 33" : "0 0 32 32"}
			fill="none"
			stroke="currentColor"
			strokeWidth={size === 16 ? 4 : 3}
			strokeLinecap="round"
			strokeLinejoin="round"
			{...(label ? {role: "img", "aria-label": label} : {"aria-hidden": true})}
		>
			<path d="M3.44 8.75L3.44 23.25L16 30.5M3.44 8.75L16 1.5L28.56 8.75M3.44 8.75L9.72 12.37M16 30.5L16 23.25M16 30.5L28.56 23.25L28.56 8.75M9.72 19.62L16 16M9.72 19.62L9.72 12.37M9.72 19.62L16 23.25M16 16L16 8.75M16 16L22.28 19.62M22.28 12.38L28.56 8.75M16 8.75L9.72 12.37M16 8.75L22.28 12.37L22.28 19.62M16 23.25L22.28 19.62" />
		</svg>
	);
}

/* UI icons (00.md §9.3): 16 px, stroke 1.5, round joins, currentColor. Squares, not circles (§6). */

/** «Started» statuses differ by `step`: the closer to the end, the fuller; the first, the middle and the last have their own colour. */
export function StatusIcon({type, name, step = {index: 0, count: 1}}: {type: StatusType; name?: string; step?: StartedStep}) {
	const label = name ?? statusTypeNames[type];
	const look = type !== "started" || step.index === 0 ? type : step.index === step.count - 1 ? "last" : "middle";
	return (
		<svg
			className={`${styles.ui} ${styles[`status_${look}`]}`}
			viewBox="0 0 16 16"
			width="16"
			height="16"
			role="img"
			aria-label={label}
		>
			<title>{label}</title>
			<rect
				x="2.25"
				y="2.25"
				width="11.5"
				height="11.5"
				fill="none"
				strokeDasharray={type === "backlog" ? "2 1.8" : undefined}
			/>
			{type === "started" ? (
				<rect x="4.5" y="4.5" width={(7 * (step.index + 1)) / (step.count + 1)} height="7" fill="currentColor" stroke="none" />
			) : null}
			{type === "completed" ? <path d="M5 8.2 7 10.2 11 5.8" fill="none" /> : null}
			{type === "canceled" ? <path d="M5.5 5.5 10.5 10.5M10.5 5.5 5.5 10.5" fill="none" /> : null}
		</svg>
	);
}

/** A question: the group of issues that wait for an answer. The name stands next to it. */
export function WaitingIcon() {
	return (
		<svg className={`${styles.ui} ${styles.waiting}`} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
			<path d="M2.25 2.25h11.5v8.5H8L4.75 13.75v-3h-2.5z" fill="none" />
			<path d="M8 4.5v2.2M8 8.6v.1" fill="none" />
		</svg>
	);
}

export function PriorityIcon({priority}: {priority: Priority}) {
	const label = priorityNames[priority];
	if (priority === 1) {
		return (
			<svg className={`${styles.ui} ${styles.urgent}`} viewBox="0 0 16 16" width="16" height="16" role="img" aria-label={label}>
				<title>{label}</title>
				<rect x="2.25" y="2.25" width="11.5" height="11.5" fill="none" />
				<path d="M8 4.8v4.2M8 11.2v.1" fill="none" />
			</svg>
		);
	}
	if (priority === 0) {
		return (
			<svg className={`${styles.ui} ${styles.none}`} viewBox="0 0 16 16" width="16" height="16" role="img" aria-label={label}>
				<title>{label}</title>
				<path d="M3 8h2M7 8h2M11 8h2" fill="none" />
			</svg>
		);
	}
	const filled = 5 - priority; // high 3, medium 2, low 1
	return (
		<svg className={styles.ui} viewBox="0 0 16 16" width="16" height="16" role="img" aria-label={label}>
			<title>{label}</title>
			{[0, 1, 2].map(bar => (
				<rect
					key={bar}
					className={bar < filled ? styles.barOn : styles.barOff}
					x={2.5 + bar * 4}
					y={10 - bar * 3}
					width="3"
					height={3.5 + bar * 3}
					stroke="none"
				/>
			))}
		</svg>
	);
}

/** A person is a portrait, a known agent its mark; any other agent is initials in a dashed square. */
export function UserAvatar({user, size = "md"}: {user: User | null; size?: "sm" | "md" | "lg"}) {
	if (!user) {
		return (
			<span className={`${styles.avatar} ${styles[size]} ${styles.empty}`} aria-hidden="true">
				<svg viewBox="0 0 16 16" width="12" height="12" className={styles.ui}>
					<rect x="4" y="2.5" width="8" height="5" fill="none" />
					<path d="M2.5 13.5c1-3 3-4 5.5-4s4.5 1 5.5 4" fill="none" />
				</svg>
			</span>
		);
	}
	const mark = user.kind === "app" ? agentMark(user.name) : undefined;
	const pixels = size === "lg" ? 32 : 16;
	return (
		<span
			className={`${styles.avatar} ${styles[size]} ${user.kind === "app" && !mark ? styles.app : styles.branded}`}
			aria-hidden="true"
			title={user.name}
		>
			{user.kind === "human" ? (
				<PersonMark id={user.id} size={pixels} />
			) : mark ? (
				<AgentMark mark={mark} size={pixels} />
			) : (
				initials(user.name || "?")
			)}
		</span>
	);
}
