import type {TestBuild, TestBuildCopy} from "./api";
import {fileSize} from "./format";
import {t} from "./language";

export const buildStates: Record<TestBuild["state"], {label: string; tone: "secondary" | "success" | "destructive" | "warning"}> = {
	waiting: {get label() { return t("Waiting"); }, tone: "secondary"},
	approval: {get label() { return t("Needs approval"); }, tone: "warning"},
	running: {get label() { return t("Building"); }, tone: "warning"},
	done: {get label() { return t("Built"); }, tone: "success"},
	failed: {get label() { return t("Failed"); }, tone: "destructive"},
	stopped: {get label() { return t("Stopped"); }, tone: "secondary"},
};

export const isOpen = (build: TestBuild) => ["waiting", "approval", "running"].includes(build.state);
/** The result is still on its way to a computer. */
export const isMoving = (build: TestBuild) => build.copies.some(copy => copy.state === "ready");

/** What the build is doing or waits for, in a line; empty when its state says it all. */
export function buildNote({computer, state, step, steps, note}: TestBuild): string {
	if (state === "approval") return t("Allow the build commands in the Domovoi app on “{name}”.", {name: computer?.name ?? ""});
	if (state === "waiting") return t("Starts when a computer with the right system is free.");
	if (state === "running") {
		const away = computer?.online ? "" : t("The computer is offline.");
		return [step ? t("Command {step} of {steps}.", {step, steps}) : "", note && `${t(note)}.`, away].filter(Boolean).join(" ");
	}
	return t(note);
}

/** Where the result is on its way to a computer. */
export function copyNote(copy: TestBuildCopy, build: TestBuild): string {
	const {name, online} = copy.computer;
	if (copy.state === "done") return t("Ready on “{name}”", {name});
	const got = copy.received ? t("{fileSize} of {fileSize2}", {fileSize: fileSize(copy.received), fileSize2: fileSize(build.size)}) : "";
	if (!online) return [t("“{name}” is offline: the build comes when it is back", {name}), got].filter(Boolean).join(", ");
	if (copy.note) return `“${name}”: ${t(copy.note)}`;
	if (build.computer && !build.computer.online) return t("“{name}” waits for “{name2}”, which is offline", {name, name2: build.computer.name});
	return got ? t("On its way to “{name}”: {got}", {name, got}) : t("“{name}” is about to get it", {name});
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
