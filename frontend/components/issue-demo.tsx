"use client";

import {useState, type ReactNode} from "react";
import {ArrowRightIcon, CheckIcon, MessageSquareIcon, RotateCcwIcon} from "lucide-react";
import {AtmosphereHero} from "@jourloy/00/components/AtmosphereHero";
import {AtmospherePanel} from "@jourloy/00/components/AtmospherePanel";
import {AtmosphereLinkAction} from "@jourloy/00/components/AtmosphereLinkAction";
import {AtmosphereNote, AtmosphereShiftTitle} from "@jourloy/00/components/AtmosphereShift";
import {IssueFolder} from "./issue-folder";
import {Lettering, PickOne} from "./landing-art";
import landing from "./landing.module.css";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {AgentMark} from "./agent-mark";
import styles from "./issue-demo.module.css";

const issues = [
	{
		id: "DOM-42",
		title: "Fix duplicate receipts",
		body: "Send one receipt per payment, even after a retry.",
		mark: "claude",
		agent: "Claude Code",
		action: "You moved the issue to Claude",
		reply: "Checkout and the payment webhook both sent receipts. Now only the webhook sends one. I added a test for retries.",
		result: "Moved to In Review",
	},
	{
		id: "DOM-41",
		title: "Filter reports by date",
		body: "Filter orders by date across time zones.",
		mark: "codex",
		agent: "Codex",
		action: "You moved the issue to Codex",
		reply: "Should the date range use the viewer’s time zone or the store’s? The same order can fall on different days.",
		result: "Waiting for your answer",
	},
	{
		id: "DOM-39",
		title: "Export orders as CSV",
		body: "Keep names with commas in one CSV column.",
		mark: "antigravity",
		agent: "Antigravity",
		action: "You asked @antigravity to check the export",
		reply: "I tested an order with a comma in the customer’s name. The export now quotes that field, so the columns line up.",
		result: "Replied in the thread",
	},
] as const;

/** The folder of the hero and the window below show the same issue; `between` stands between them. */
export function IssueDemo({between}: {between: ReactNode}) {
	const [selected, setSelected] = useState(0);
	const [run, setRun] = useState(0);
	const issue = issues[selected];
	return (
		<>
			<AtmosphereHero
				layout="split"
				titleId="landing-title"
				titleLabel="One backlog for people and agents"
				className={landing.hero}
				motion={false}
				classNames={{
					shell: landing.heroShell,
					copy: landing.copy,
					title: landing.title,
					description: landing.description,
					actions: landing.actions,
					scene: landing.scene,
				}}
				title={
					<AtmosphereShiftTitle
						lines={["One backlog", "for people"]}
						correction={{
							removed: "only",
							replacement: "and agents",
							replayLabel: "Replay handwriting",
							drawing: <Lettering />,
						}}
					/>
				}
				description="Assign an issue to Claude Code, Codex or Antigravity. They work in your local project folder and reply in the same thread."
				actions={<AtmosphereLinkAction href="/#workflow">How it works</AtmosphereLinkAction>}
				scene={<IssueFolder issues={issues} selected={selected} onSelect={setSelected} />}
			/>
			{between}
			<AtmospherePanel
				band="lilac"
				id="demo"
				padding="none"
				aria-labelledby="demo-title"
				className={styles.panel}
			>
				<div className={landing.wrap}>
					<div className={styles.demoTitle}>
						<h2 id="demo-title">Inside an issue</h2>
						<svg viewBox="0 0 120 58" aria-hidden="true">
							<path
								d="M110 28Q60 -6 11 48M10 24L9 50L39 48"
								stroke="currentColor"
								fill="none"
								strokeLinecap="round"
								strokeWidth="4"
							/>
						</svg>
						<AtmosphereNote aria-hidden="true">
							<PickOne />
						</AtmosphereNote>
					</div>
					<AtmosphereWindow
						path={["Domovoi", "Issues"]}
						titleAside="Interactive demo"
						bodyClassName={styles.demo}
					>
						<div className={styles.issues} role="group" aria-label="Select an example issue">
							{issues.map((item, index) => (
								<button
									type="button"
									key={item.id}
									aria-pressed={index === selected}
									className={styles.issue}
									onClick={() => setSelected(index)}
								>
									<AgentMark mark={item.mark} />
									<span>
										<span className={styles.id}>{item.id}</span>
										{item.title}
									</span>
									<ArrowRightIcon size={16} aria-hidden="true" />
								</button>
							))}
						</div>
						<div className={styles.thread} data-agent={issue.mark}>
							<div className={styles.heading}>
								<strong>Activity</strong>
								<button
									type="button"
									className={styles.replay}
									onClick={() => setRun(run + 1)}
								>
									<RotateCcwIcon size={14} aria-hidden="true" />
									Replay
								</button>
							</div>
							<div aria-live="polite" aria-atomic="true">
								<div className={styles.events} key={issue.id + run}>
									<p>
										<ArrowRightIcon size={16} aria-hidden="true" />
										{issue.action}
									</p>
									<div>
										<strong>
											<AgentMark mark={issue.mark} />
											{issue.agent}
										</strong>
										{issue.reply}
									</div>
									<p>
										{selected === 0 ? (
											<CheckIcon size={16} aria-hidden="true" />
										) : (
											<MessageSquareIcon size={16} aria-hidden="true" />
										)}
										{issue.result}
									</p>
								</div>
							</div>
						</div>
					</AtmosphereWindow>
				</div>
			</AtmospherePanel>
		</>
	);
}
