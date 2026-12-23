import type {Shipment, ShipmentTarget} from "./api";

export const shipmentStates: Record<Shipment["state"], {label: string; tone: "secondary" | "success" | "destructive" | "warning"}> = {
	running: {label: "Running", tone: "warning"},
	done: {label: "Done", tone: "success"},
	failed: {label: "Failed", tone: "destructive"},
	stopped: {label: "Stopped", tone: "secondary"},
};

export const targetStates: Record<ShipmentTarget["state"], {label: string; tone: "secondary" | "success" | "destructive" | "warning"}> = {
	waiting: {label: "Waiting", tone: "secondary"},
	approval: {label: "Needs approval", tone: "warning"},
	running: {label: "Building", tone: "warning"},
	done: {label: "Done", tone: "success"},
	failed: {label: "Failed", tone: "destructive"},
	stopped: {label: "Stopped", tone: "secondary"},
};

/** What the target is doing or waits for, in a line; empty when its state says it all. */
export function targetNote(target: ShipmentTarget): string {
	const {computer, state, step, steps, note} = target;
	if (state === "approval") return `Allow the release commands in the Domovoi app on “${computer?.name ?? ""}”.`;
	if (state === "waiting") {
		if (!computer) return "The computer was disconnected from the workspace. Stop the release and start it again.";
		if (!computer.online) return `“${computer.name}” is offline. The build will start once the Domovoi app is running there.`;
		return target.check ? "Starts when all platforms are ready." : "Starts soon.";
	}
	if (state === "running") {
		const away = computer?.online ? "" : "The computer is offline.";
		return [step ? `Command ${step} of ${steps}.` : "", note && `${note}.`, away].filter(Boolean).join(" ");
	}
	return note;
}

/** An issue for an agent about what has not been released, with the end of each log. */
export function shipmentIssue(shipment: Shipment, logs: {target: ShipmentTarget; log: string}[]): {title: string; description: string} {
	const {sha, subject} = shipment.commit;
	const parts = logs.map(({target, log}) => {
		// A fence longer than any in the log, so that the log cannot close it.
		const fence = "`".repeat(Math.max(3, ...[...log.matchAll(/`+/g)].map(([run]) => run.length + 1)));
		return `**${target.name}** — ${target.note || "no explanation"}\n\n${fence}\n${log.slice(-6000).trim()}\n${fence}`;
	});
	return {
		title: `Fix the release: ${logs.map(({target}) => target.name).join(", ")}`,
		description: [
			`The release of commit \`${sha.slice(0, 7)}\` “${subject}” failed. The release commands are in \`.domovoi/release.json\`.`,
			...parts,
			"Find the cause and fix it in the project. Do not start the release itself.",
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
