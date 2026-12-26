"use client";

import {PlayIcon} from "lucide-react";
import {useCallback, useEffect, useState} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Automation, type AutomationInput, type Computer} from "@/lib/api";
import {inputOf, type AutomationState} from "@/lib/automation";
import {ago} from "@/lib/format";
import {t} from "@/lib/language";
import {PauseButton} from "./agent-pauses";
import {useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import styles from "./automation.module.css";

/** A computer that went silent sends no event, so the page asks on its own too. */
const REFRESH_MS = 30_000;

/** How agents work and what the computer has reported, kept fresh, and a way to read it again; null until it is read. */
export function useAutomation(active = true): [AutomationState | null, () => Promise<void>] {
	const {slug} = useWorkspace();
	const [state, setState] = useState<AutomationState | null>(null);
	const load = useCallback(async () => {
		// What is on the screen stays while the service does not answer.
		if (active) await api.automation(slug).then(setState, () => undefined);
	}, [slug, active]);
	useEffect(() => {
		void load();
		const timer = setInterval(load, REFRESH_MS);
		return () => clearInterval(timer);
	}, [load]);
	useIssuesChanged(load);
	return [state, load];
}

/** Saves a change of the settings at once. `busy` until the page shows it: two changes in a row must not undo each other. */
export function useAgentSettings(automation: Automation | null | undefined, onSaved: () => Promise<void>) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	/** Whether it is saved: otherwise the person has been told why. */
	const save = async (change: Partial<AutomationInput>): Promise<boolean> => {
		if (!automation || busy) return false;
		setBusy(true);
		try {
			await api.saveAutomation(ws.slug, {...inputOf(automation), ...change});
			// Which agents take issues of a project depends on the settings, and with it the statuses shown.
			await Promise.all([onSaved(), ws.reload()]);
			return true;
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not save the settings. Try again.")), type: "error"});
			return false;
		} finally {
			setBusy(false);
		}
	};
	return {save, busy};
}

/** Whether the computers are on and what they are busy with, and the pause of all work. */
export function ComputerState({
	automation,
	computers,
	onChange,
}: {
	automation: Automation | null;
	computers: Computer[];
	onChange: () => Promise<void>;
}) {
	const ws = useWorkspace();
	const online = computers.filter(computer => computer.online);
	// The last one to be heard of, for when none is on.
	const computer = online[0] ?? computers.toSorted((a, b) => (b.reportedAt ?? "").localeCompare(a.reportedAt ?? ""))[0];
	const version = computers.length === 1 && computer?.version ? t(" Domovoi {version}.", {version: computer.version}) : "";
	const all = automation?.paused ?? false;
	const resting = online.filter(item => item.pausedAt);
	const paused = all || (resting.length > 0 && resting.length === online.length);
	const [busy, setBusy] = useState(false);

	// The pause of everything goes, or else those of the computers; those of a project, a kind of work or an issue stay.
	const resume = async () => {
		setBusy(true);
		try {
			if (all) await api.pauseAgents(ws.slug, false);
			else await Promise.all(resting.map(item => api.pauseComputer(ws.slug, item.id, false)));
			await onChange();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not resume the work.")), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	const running = online
		.flatMap(item => item.agents)
		.reduce((sum, agent) => sum + agent.running.length, 0);
	const some = [
		!paused && resting.length ? t(" Paused: {resting}.", {resting: resting.map(item => item.name).join(", ")}) : "",
		!paused && automation?.pauses?.length ? t(" Some work is paused, see the list below.") : "",
	].join("");
	return (
		<div className={styles.computer}>
			<Badge variant={computer?.online ? (paused ? "warning" : "success") : "outline"}>
				{!computer
					? t("Not connected")
					: !computer.online
						? t("Offline")
						: paused
							? t("Paused")
							: t("Online")}
			</Badge>
			<p>
				{!computer?.reportedAt ? (
					<>
						{t("The app has not reported on its agents yet. Install the latest version of Domovoi, sign in there and wait for the first check.{part}", {part: automation ? null : t(" The initial settings will appear here on their own.")})}
					</>
				) : !computer.online ? (
					t("Last report from the app: {ago}. It will apply changes when it starts again.", {ago: ago(computer.reportedAt)})
				) : paused ? (
					running ? t("Agents do not pick up new issues, in progress: {running}.{version}", {running, version}) : t("Agents do not pick up new issues.{version}", {version})
				) : (
					`${running ? t("Issues in progress: {running}", {running}) : t("Agents are waiting for issues")}.${some}${version}`
				)}
			</p>
			{automation && ws.isOwner ? (
				<>
					{/* Also while all work is paused: a project paused now stays so after the rest is resumed. */}
					<PauseButton onPaused={onChange} />
					{paused ? (
						<Button
							variant="outline"
							size="sm"
							disabled={busy}
							aria-busy={busy || undefined}
							onClick={() => void resume()}
						>
							<PlayIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Resume")}
						</Button>
					) : null}
				</>
			) : null}
		</div>
	);
}
