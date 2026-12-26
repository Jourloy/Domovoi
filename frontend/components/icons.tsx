import type {Priority, Status, StatusType, User} from "@/lib/api";
import {initials, priorityNames, startedStep, statusTypeNames, type StartedStep} from "@/lib/format";
import {agentMark, AgentMark, FaintMark} from "./agent-mark";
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

/** GitHub's own mark: lucide has no brand icons. */
export function GitHubMark({size = 20}: {size?: number}) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
			<path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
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

/** The icon of a status of the workspace: the faint ghost of the agent it belongs to, or that of its type. */
export function StatusMark({status, statuses}: {status: Status; statuses: Status[]}) {
	// The status of an issue does not say whose it is; that of the workspace does.
	const mark = statuses.find(item => item.id === status.id)?.agentId ? agentMark(status.name) : undefined;
	if (!mark) return <StatusIcon type={status.type} name={status.name} step={startedStep(status, statuses)} />;
	return (
		<svg className={styles.faint} viewBox="0 0 16 16" width="16" height="16" shapeRendering="crispEdges" role="img" aria-label={status.name}>
			<title>{status.name}</title>
			<FaintMark mark={mark} />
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
