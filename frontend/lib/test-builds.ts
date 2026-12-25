import type {TestBuild, TestBuildCopy} from "./api";
import {fileSize} from "./format";

export const buildStates: Record<TestBuild["state"], {label: string; tone: "secondary" | "success" | "destructive" | "warning"}> = {
	waiting: {label: "Waiting", tone: "secondary"},
	approval: {label: "Needs approval", tone: "warning"},
	running: {label: "Building", tone: "warning"},
	done: {label: "Built", tone: "success"},
	failed: {label: "Failed", tone: "destructive"},
	stopped: {label: "Stopped", tone: "secondary"},
};

export const isOpen = (build: TestBuild) => ["waiting", "approval", "running"].includes(build.state);
/** The result is still on its way to a computer. */
export const isMoving = (build: TestBuild) => build.copies.some(copy => copy.state === "ready");

/** What the build is doing or waits for, in a line; empty when its state says it all. */
export function buildNote({computer, state, step, steps, note}: TestBuild): string {
	if (state === "approval") return `Allow the build commands in the Domovoi app on “${computer?.name ?? ""}”.`;
	if (state === "waiting") return "Starts when a computer with the right system is free.";
	if (state === "running") {
		const away = computer?.online ? "" : "The computer is offline.";
		return [step ? `Command ${step} of ${steps}.` : "", note && `${note}.`, away].filter(Boolean).join(" ");
	}
	return note;
}

/** Where the result is on its way to a computer. */
export function copyNote(copy: TestBuildCopy, build: TestBuild): string {
	const {name, online} = copy.computer;
	if (copy.state === "done") return `Ready on “${name}”`;
	const got = copy.received ? `${fileSize(copy.received)} of ${fileSize(build.size)}` : "";
	if (!online) return [`“${name}” is offline: the build comes when it is back`, got].filter(Boolean).join(", ");
	if (copy.note) return `“${name}”: ${copy.note}`;
	if (build.computer && !build.computer.online) return `“${name}” waits for “${build.computer.name}”, which is offline`;
	return got ? `On its way to “${name}”: ${got}` : `“${name}” is about to get it`;
}

/** The newest build of each name: the list comes newest first. */
export function latestBuilds(builds: TestBuild[]): TestBuild[] {
	return builds.filter((build, i) => builds.findIndex(other => other.name === build.name) === i);
}

/** What the page shows a project that has no file yet. */
export const EXAMPLE = `{
  "builds": [
    {
      "name": "macOS",
      "os": "windows",
      "steps": ["godot --headless --export-release macOS build/mac/Game.zip"],
      "result": "build/mac/Game.zip"
    }
  ]
}`;
