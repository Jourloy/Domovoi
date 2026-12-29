import type {Me, Project} from "./api";
import {withoutLanguage} from "./language/list";

const LAST_WORKSPACE = "domovoi:workspace";

export function showProjectSections(project: Project) {
	return !project.build || project.build.stage === "done";
}

/**
 * Pinned first, then the rest, both by name: the API puts the last changed first, and the menu would
 * reorder while one works.
 */
export function menuOrder<T extends Pick<Project, "id" | "name">>(projects: T[], pinned: string[]): T[] {
	const rank = (project: T) => (pinned.includes(project.id) ? 0 : 1);
	return [...projects].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "en"));
}

/** Only paths inside this site: `/w/x`, not `//evil.example` or a full address. Without the language: the page adds its own. */
export function safeNext(value: string | null | undefined): string | null {
	const path = value && withoutLanguage(value);
	return path && path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\") ? path : null;
}

/** The token of the invite a person came with, from the page they are sent back to after the sign-in. */
export function inviteOf(next: string | null | undefined): string | null {
	return /^\/invite\/([\w-]+)$/.exec(safeNext(next) ?? "")?.[1] ?? null;
}

export function rememberWorkspace(slug: string) {
	try {
		localStorage.setItem(LAST_WORKSPACE, slug);
	} catch {
		// Private mode: the first workspace opens next time instead.
	}
}

function lastWorkspace(): string | null {
	try {
		return localStorage.getItem(LAST_WORKSPACE);
	} catch {
		return null;
	}
}

/** Where a signed-in person lands: the asked page, the onboarding, or the last workspace. */
export function homePath(me: Me, next?: string | null): string {
	const asked = safeNext(next);
	if (!me.user.name.trim() || me.workspaces.length === 0) {
		// These pages ask for the name and the workspace themselves.
		return ["/invite/", "/connect?", "/oauth/authorize?"].some(page => asked?.startsWith(page)) ? asked! : "/onboarding";
	}
	if (asked) return asked;
	const last = lastWorkspace();
	const workspace = me.workspaces.find(item => item.slug === last) ?? me.workspaces[0];
	return `/w/${workspace.slug}`;
}

/** What the tray app asks for when it opens /connect, or null when the address is not its own. */
export function connectRequest(params: {get(name: string): string | null; getAll(name: string): string[]}) {
	const port = Number(params.get("port"));
	const state = params.get("state");
	const challenge = params.get("challenge");
	const agents = params.getAll("agent");
	if (!Number.isInteger(port) || port < 1024 || port > 65535 || !state || !challenge || agents.length === 0) return null;
	return {
		agents,
		challenge,
		/** The app listens on the loopback address only, so the code never leaves this computer. */
		callback: (result: {code: string} | {error: string}) =>
			`http://127.0.0.1:${port}/callback?${new URLSearchParams({...result, state})}`,
	};
}
