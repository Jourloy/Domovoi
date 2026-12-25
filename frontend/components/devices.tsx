"use client";

import {PencilIcon, XIcon} from "lucide-react";
import {useId, useState, type FormEvent} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/ui/button";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Computer} from "@/lib/api";
import {osNames, specsText} from "@/lib/automation";
import {ago} from "@/lib/format";
import {t} from "@/lib/language";
import {ComputerNotesDialog} from "./agent-rules";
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
					{t("Computers")}
				</h3>
				<p className={app.muted}>
					{t("To add a computer, install the Domovoi app on it and sign in to this workspace. Choose which projects each computer takes below, in “Projects”. Add tags for what a computer has, such as a game engine: an issue can then ask for a computer with that tag or system.")}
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
	const [noting, setNoting] = useState(false);
	const running = computer.agents.reduce((sum, agent) => sum + agent.running.length, 0);
	const details = [
		computer.os ? `${osNames[computer.os]} ${computer.specs?.osVersion ?? ""}`.trim() : t("Unknown system, update the app"),
		computer.version ? t("Domovoi {version}", {version: computer.version}) : null,
		!computer.reportedAt
			? t("never connected")
			: !computer.online
				? t("last report: {ago}", {ago: ago(computer.reportedAt)})
				: running
					? t("issues in progress: {running}", {running})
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
				label={t("Name##of a thing")}
				value={computer.name}
				onSave={name => act(api.renameComputer(ws.slug, computer.id, name), t("Could not rename the computer."))}
			/>
			<div className={styles.deviceState}>
				<Badge variant={computer.online ? "success" : "outline"}>{computer.online ? t("Online") : t("Offline")}</Badge>
				{computer.pausedAt ? <Badge variant="warning">{t("Paused")}</Badge> : null}
				{computer.main && !alone ? <Badge variant="outline">{t("Main")}</Badge> : null}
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
								computer.pausedAt ? t("Could not resume the computer.") : t("Could not pause the computer.")
							)
						}
					>
						{computer.pausedAt ? t("Resume") : t("Pause")}
					</Button>
				) : null}
				{/* An app that does not tell which computer it is keeps its keys, so it would come back at once. */}
				{computer.os || !computer.online ? (
					<Confirm
						trigger={
							<Button variant="ghost" size="sm" disabled={busy} className={styles.deviceAction}>
								{t("Disconnect")}
							</Button>
						}
						title={t("Disconnect “{name}”?", {name: computer.name})}
						description={alone ? t("The app on this computer will lose access and its agents will stop. To bring the computer back, sign in to the app on it again.") : t("The app on this computer will lose access and its agents will stop. Its projects will move to the main computer. To bring the computer back, sign in to the app on it again.")}
						action={t("Disconnect")}
						onConfirm={() =>
							void act(api.disconnectComputer(ws.slug, computer.id), t("Could not disconnect the computer."))
						}
					/>
				) : null}
			</div>
			<p className={app.muted}>{details.join(" · ")}</p>
			{computer.specs ? <p className={app.muted}>{specsText(computer.specs)}</p> : null}
			{/* An older API keeps no tags. */}
			{computer.tags ? (
				<DeviceTags
					name={computer.name}
					tags={computer.tags}
					busy={busy}
					onChange={tags => act(api.saveComputerTags(ws.slug, computer.id, tags), t("Could not save the tags."))}
				/>
			) : null}
			{/* An older API keeps no notes. */}
			{computer.notes === undefined ? null : (
				<div className={styles.deviceNotes}>
					<p className={app.muted}>{computer.notes || t("No notes for agents")}</p>
					<Button
						variant="outline"
						size="sm"
						aria-label={computer.notes ? t("Edit notes for agents on “{name}”", {name: computer.name}) : t("Add notes for agents on “{name}”", {name: computer.name})}
						onClick={() => setNoting(true)}
					>
						<PencilIcon aria-hidden="true" data-icon="inline-start" />
						{computer.notes ? t("Edit notes") : t("Add notes")}
					</Button>
				</div>
			)}
			{noting ? (
				<ComputerNotesDialog
					computer={computer}
					onSave={async notes => {
						await api.saveComputerNotes(ws.slug, computer.id, notes);
						await onChange();
					}}
					onClose={() => setNoting(false)}
				/>
			) : null}
		</li>
	);
}

/** What the computer has, for issues that cannot be done on just any: a game engine, a program, a graphics card. */
function DeviceTags({
	name,
	tags,
	busy,
	onChange,
}: {
	name: string;
	tags: string[];
	busy: boolean;
	onChange: (tags: string[]) => Promise<void>;
}) {
	const id = useId();
	const [draft, setDraft] = useState("");
	const tag = draft.trim();

	const add = async (event: FormEvent) => {
		event.preventDefault();
		if (!tag) return;
		await onChange([...tags, tag]);
		setDraft("");
	};

	return (
		<div className={styles.deviceTags}>
			<form className={app.inline} onSubmit={add}>
				<Field>
					<FieldLabel htmlFor={id}>{t("Tags")}</FieldLabel>
					<Input
						id={id}
						value={draft}
						maxLength={40}
						placeholder={t("For example, Unreal 5.9")}
						onChange={event => setDraft(event.target.value)}
					/>
				</Field>
				{tag ? (
					<Button type="submit" variant="outline" disabled={busy}>
						{t("Add")}
					</Button>
				) : null}
			</form>
			{tags.length ? (
				<ul aria-label={t("Tags of “{name}”", {name})}>
					{tags.map(item => (
						<li key={item}>
							<Badge variant="outline">{item}</Badge>
							<Button
								variant="ghost"
								size="icon-sm"
								disabled={busy}
								aria-label={t("Remove the tag “{item}”", {item})}
								onClick={() => void onChange(tags.filter(other => other !== item))}
							>
								<XIcon aria-hidden="true" strokeWidth={1.5} />
							</Button>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}
