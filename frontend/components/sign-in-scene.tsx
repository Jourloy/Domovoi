import {useState} from "react";
import {AtmosphereGlyphField} from "@jourloy/00/components/AtmosphereGlyphField";
import {AtmosphereWindow} from "@/components/cast/window";
import {picked} from "@/components/cast/figures";
import type {Priority, StatusType, User} from "@/lib/api";
import {t} from "@/lib/language";
import {PriorityIcon, StatusIcon, UserAvatar} from "./icons";
import styles from "./sign-in-scene.module.css";

const anna: User = {id: "anna", get name() { return t("Anna Reed"); }, kind: "human"};
const eli: User = {id: "eli", get name() { return t("Eli Brooks"); }, kind: "human"};
const agent: User = {id: "claude", get name() { return t("Claude"); }, kind: "app"};

type Row = {id: string; title: string; priority: Priority; assignee: User; reply: string};
const groups: {name: string; type: StatusType; rows: Row[]}[] = [
	{
		get name() { return t("In Progress"); },
		type: "started",
		rows: [
			{
				id: "DOM-18",
				get title() { return t("Order email arrives twice"); },
				priority: 2,
				assignee: agent,
				get reply() { return t("The email was queued both on payment and on confirmation. I kept one place and added a test."); },
			},
			{
				id: "DOM-21",
				get title() { return t("Date filter in reports"); },
				priority: 3,
				assignee: eli,
				get reply() { return t("Added the date picker. Next I will check how the report counts orders between two months."); },
			},
		],
	},
	{
		get name() { return t("Todo"); },
		type: "unstarted",
		rows: [
			{
				id: "DOM-23",
				get title() { return t("Copy for the payment page"); },
				priority: 3,
				assignee: anna,
				get reply() { return t("I will write two texts: one for after the payment, the other for when the bank declines it."); },
			},
			{
				id: "DOM-24",
				get title() { return t("Test for a repeated payment"); },
				priority: 4,
				assignee: agent,
				get reply() { return t("I will check that a double click on the button charges only once."); },
			},
		],
	},
	{
		get name() { return t("Done"); },
		type: "completed",
		rows: [
			{
				id: "DOM-16",
				get title() { return t("Search by order number"); },
				priority: 2,
				assignee: eli,
				get reply() { return t("You can now paste the whole number, with the hash sign and spaces."); },
			},
		],
	},
];

/** The other half of the sign-in page: the tracker with sample issues, drawn with the marks the real screens use. */
export function SignInScene() {
	const [selected, select] = useState(groups[0].rows[0]);
	return (
		<div className={styles.scene}>
			<AtmosphereGlyphField placement="full" />
			<div className={styles.windows}>
				<span className={styles.hint}>{t("Choose an issue ↓")}</span>
				<AtmosphereWindow as="figure" title={t("Issues")} footer={t("An example with a fictional team")}>
					{groups.map(group => (
						<div key={group.name}>
							<p className={styles.group}>
								<StatusIcon type={group.type} name={group.name} />
								{group.name}
								<span className={styles.muted}>{group.rows.length}</span>
							</p>
							<ul className={styles.rows}>
								{group.rows.map(row => (
									<li key={row.id}>
										<button
											{...picked(selected === row, "example")}
											type="button"
											className={styles.row}
											aria-pressed={selected === row}
											onClick={() => select(row)}
										>
											<PriorityIcon priority={row.priority} />
											<span className={styles.muted}>{row.id}</span>
											<span className={styles.title}>{row.title}</span>
											<UserAvatar user={row.assignee} size="sm" />
										</button>
									</li>
								))}
							</ul>
						</div>
					))}
				</AtmosphereWindow>
				<div aria-live="polite" className={styles.reply}>
					<AtmosphereWindow key={selected.id} as="figure" title={selected.id} padded className={styles.comment}>
						<p className={styles.author}>
							<UserAvatar user={selected.assignee} size="sm" />
							<strong>{selected.assignee.name}</strong>
							{selected.assignee.kind === "app" ? <span className={styles.agentTag}>{t("agent")}</span> : null}
						</p>
						<p className={styles.text}>{selected.reply}</p>
					</AtmosphereWindow>
				</div>
			</div>
		</div>
	);
}
