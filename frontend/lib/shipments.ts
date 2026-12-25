import type {Shipment, ShipmentTarget} from "./api";
import {t} from "./language";

export const shipmentStates: Record<Shipment["state"], {label: string; tone: "secondary" | "success" | "destructive" | "warning"}> = {
	running: {get label() { return t("Running"); }, tone: "warning"},
	done: {get label() { return t("Done"); }, tone: "success"},
	failed: {get label() { return t("Failed"); }, tone: "destructive"},
	stopped: {get label() { return t("Stopped"); }, tone: "secondary"},
};

export const targetStates: Record<ShipmentTarget["state"], {label: string; tone: "secondary" | "success" | "destructive" | "warning"}> = {
	waiting: {get label() { return t("Waiting"); }, tone: "secondary"},
	approval: {get label() { return t("Needs approval"); }, tone: "warning"},
	running: {get label() { return t("Building"); }, tone: "warning"},
	done: {get label() { return t("Done"); }, tone: "success"},
	failed: {get label() { return t("Failed"); }, tone: "destructive"},
	stopped: {get label() { return t("Stopped"); }, tone: "secondary"},
};

/** What the target is doing or waits for, in a line; empty when its state says it all. */
export function targetNote(target: ShipmentTarget): string {
	const {computer, state, step, steps, note} = target;
	if (state === "approval") return t("Allow the release commands in the Domovoi app on “{name}”.", {name: computer?.name ?? ""});
	if (state === "waiting") {
		if (!computer) return t("The computer was disconnected from the workspace. Stop the release and start it again.");
		if (!computer.online) return t("“{name}” is offline. The build will start once the Domovoi app is running there.", {name: computer.name});
		return target.check ? t("Starts when all platforms are ready.") : t("Starts soon.");
	}
	if (state === "running") {
		const away = computer?.online ? "" : t("The computer is offline.");
		return [step ? t("Command {step} of {steps}.", {step, steps}) : "", note && `${t(note)}.`, away].filter(Boolean).join(" ");
	}
	return t(note);
}

/** An issue for an agent about what has not been released, with the end of each log. */
export function shipmentIssue(shipment: Shipment, logs: {target: ShipmentTarget; log: string}[]): {title: string; description: string} {
	const {sha, subject} = shipment.commit;
	const parts = logs.map(({target, log}) => {
		// A fence longer than any in the log, so that the log cannot close it.
		const fence = "`".repeat(Math.max(3, ...[...log.matchAll(/`+/g)].map(([run]) => run.length + 1)));
		return `**${target.name}** — ${target.note || t("no explanation")}\n\n${fence}\n${log.slice(-6000).trim()}\n${fence}`;
	});
	return {
		title: t("Fix the release: {logs}", {logs: logs.map(({target}) => target.name).join(", ")}),
		description: [
			t("The release of commit `{sha}` “{subject}” failed. The release commands are in `.domovoi/release.json`.", {sha: sha.slice(0, 7), subject}),
			...parts,
			t("Find the cause and fix it in the project. Do not start the release itself."),
		].join("\n\n"),
	};
}

/** What the page shows a project that has no file yet. */
export const EXAMPLE = `{
  "channels": ["testing"],
  "targets": [
    {
      "name": "Windows and Linux",
      "os": "windows",
      "steps": ["pwsh -NoProfile -File Tools/Release.ps1"]
    },
    {
      "name": "macOS",
      "os": "macos",
      "steps": ["bash Tools/release-mac.sh"]
    }
  ]
}`;
