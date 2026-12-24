"use client";

import {ChevronDownIcon} from "lucide-react";
import {useState} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/ui/button";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Computer} from "@/lib/api";
import {osNames} from "@/lib/automation";
import {ago} from "@/lib/format";
import {Confirm} from "./confirm";
import {NameEditor} from "./name-editor";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./automation.module.css";

/** The computers signed in to the workspace: their names can be changed, and one that is not needed turned away. */
export function Devices({computers, onChange}: {computers: Computer[]; onChange: () => Promise<void>}) {
	return (
		<section className={styles.group} aria-labelledby="devices-title">
			<div className={styles.groupHead}>
				<h3 id="devices-title" className={styles.groupTitle}>
					Computers
				</h3>
				<p className={app.muted}>
					To add a computer, install the Domovoi app on it and sign in to this workspace. Choose which projects each
					computer takes below, in “Projects”.
				</p>
			</div>
			<ul className={styles.devices}>
				{computers.map(computer => (
					<Device key={computer.id} computer={computer} alone={computers.length === 1} onChange={onChange} />
				))}
			</ul>
		</section>
	);
}

function Device({
	computer,
	alone,
	onChange,
}: {
	computer: Computer;
	alone: boolean;
	onChange: () => Promise<void>;
}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	const running = computer.agents.reduce((sum, agent) => sum + agent.running.length, 0);
	const details = [
		computer.os ? osNames[computer.os] : "Unknown system, update the app",
		computer.version ? `Domovoi ${computer.version}` : null,
		!computer.reportedAt
			? "never connected"
			: !computer.online
				? `last report: ${ago(computer.reportedAt)}`
				: running
					? `issues in progress: ${running}`
					: null,
	].filter(Boolean);

	const act = async (action: Promise<void>, failure: string) => {
		setBusy(true);
		try {
			await action;
			await onChange();
		} catch (cause) {
			toast.add({title: errorText(cause, failure), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	return (
		<li className={styles.device}>
			<NameEditor
				label="Name"
				value={computer.name}
				onSave={name => act(api.renameComputer(ws.slug, computer.id, name), "Could not rename the computer.")}
			/>
			<div className={styles.deviceState}>
				<Badge variant={computer.online ? "success" : "outline"}>{computer.online ? "Online" : "Offline"}</Badge>
				{computer.pausedAt ? <Badge variant="warning">Paused</Badge> : null}
				{computer.main && !alone ? <Badge variant="outline">Main</Badge> : null}
				{/* An older API pauses only all computers together. */}
				{computer.pausedAt !== undefined ? (
					<Button
						variant="ghost"
						size="sm"
						disabled={busy}
						className={styles.deviceAction}
						onClick={() =>
							void act(
								api.pauseComputer(ws.slug, computer.id, !computer.pausedAt),
								`Could not ${computer.pausedAt ? "resume" : "pause"} the computer.`
							)
						}
					>
						{computer.pausedAt ? "Resume" : "Pause"}
					</Button>
				) : null}
				{/* An app that does not tell which computer it is keeps its keys, so it would come back at once. */}
				{computer.os || !computer.online ? (
					<Confirm
						trigger={
							<Button variant="ghost" size="sm" disabled={busy} className={styles.deviceAction}>
								Disconnect
							</Button>
						}
						title={`Disconnect “${computer.name}”?`}
						description={`The app on this computer will lose access and its agents will stop. ${
							alone ? "" : "Its projects will move to the main computer. "
						}To bring the computer back, sign in to the app on it again.`}
						action="Disconnect"
						onConfirm={() =>
							void act(api.disconnectComputer(ws.slug, computer.id), "Could not disconnect the computer.")
						}
					/>
				) : null}
			</div>
			<p className={app.muted}>{details.join(" · ")}</p>
			{/* An older API keeps no notes. */}
			{computer.notes === undefined ? null : (
				<Notes
					value={computer.notes}
					busy={busy}
					onSave={notes => act(api.saveComputerNotes(ws.slug, computer.id, notes), "Could not save the notes.")}
				/>
			)}
		</li>
	);
}

/** What the agents on this computer have to know of it, folded under its first line. */
function Notes({value, busy, onSave}: {value: string; busy: boolean; onSave: (notes: string) => Promise<void>}) {
	const [draft, setDraft] = useState<string | null>(null);
	const text = draft ?? value;
	const changed = text.trim() !== value;
	return (
		<Collapsible>
			<CollapsibleTrigger className={styles.notesTrigger}>
				<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				<span>{value ? `Notes for agents: ${value.split("\n")[0]}` : "Add notes for agents"}</span>
			</CollapsibleTrigger>
			<CollapsibleContent>
				<div className={styles.notes}>
					<Textarea
						aria-label="Notes for agents on this computer"
						value={text}
						rows={3}
						maxLength={2000}
						placeholder="For example: Unity is in D:\Unity, there is no graphics card, leave the folder D:\Work alone"
						onChange={event => setDraft(event.target.value)}
					/>
					{changed ? (
						<Button
							variant="outline"
							size="sm"
							disabled={busy}
							aria-busy={busy || undefined}
							onClick={() => void onSave(text.trim()).then(() => setDraft(null))}
						>
							Save
						</Button>
					) : null}
				</div>
			</CollapsibleContent>
		</Collapsible>
	);
}
