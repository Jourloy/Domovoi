/* What the same-origin proxy (app/api/v1/[...path]/route.ts) lets through, kept apart to be tested. */

const authRoutes: Record<string, string> = {
	"oauth/exchange": "POST",
	refresh: "POST",
	logout: "POST",
};
/** The Domovoi API signs people in by email and password, unless the site has a sign-in service of its own. */
const ownAuthRoutes: Record<string, string> = {login: "POST", register: "POST", refresh: "POST", logout: "POST"};
const backendRoots = new Set(["me", "workspaces", "invites", "connections", "admin", "mcp"]);

export function originOf(value: string | undefined, fallback: string): string {
	try {
		return new URL(value || fallback).origin;
	} catch {
		return fallback;
	}
}

/** People run this server themselves: only the hosted site has a sign-in service. Read at run time, so one image serves both. */
export const selfHosted = () => !process.env.AUTH_BACKEND_HOST;

/** Session routes of central Auth (or of the API itself on a server of one's own), and the Domovoi API for the site, the tray app and MCP clients. */
export function allowedTarget(parts: string[], method: string, own = false): "auth" | "backend" | null {
	if (parts.length === 0 || parts.some(part => part === "" || part === "." || part === "..")) return null;
	if (parts[0] === "auth") {
		if (own) return ownAuthRoutes[parts.slice(1).join("/")] === method ? "auth" : null;
		// The sign-in options of a project: which provider buttons to draw.
		if (parts.length === 4 && parts[1] === "projects" && parts[3] === "methods") return method === "GET" ? "auth" : null;
		return authRoutes[parts.slice(1).join("/")] === method ? "auth" : null;
	}
	// An order of a connected service, with the key of its project.
	if (parts[0] === "orders") return method === "POST" && parts.length === 1 ? "backend" : null;
	if (parts[0] === "intake" || parts[0] === "requests") return isIntake(parts, method) ? "backend" : null;
	if (parts[0] === "telemetry") return !own && isServerReport(parts, method) ? "backend" : null;
	return backendRoots.has(parts[0]) ? "backend" : null;
}

/**
 * A bug from a project's game or site, `POST /api/v1/intake/{token}`, or a request of a client from a form,
 * `POST /api/v1/requests/{token}`. The token is the whole access and no cookie goes on, so they may come from any origin.
 */
export function isIntake(parts: string[], method: string): boolean {
	return method === "POST" && parts.length === 2 && (parts[0] === "intake" || parts[0] === "requests");
}

/** The daily statistics of a server somebody runs themselves: from a program, without a session or a cookie. */
export function isServerReport(parts: string[], method: string): boolean {
	return method === "POST" && parts.length === 1 && parts[0] === "telemetry";
}

const connectorRoutes: Record<string, string[]> = {
	"/mcp": ["GET", "POST", "DELETE"],
	"/oauth/token": ["POST"],
	"/oauth/register": ["POST"],
	"/oauth/revoke": ["POST"],
	"/.well-known/oauth-protected-resource": ["GET"],
	"/.well-known/oauth-protected-resource/mcp": ["GET"],
	"/.well-known/oauth-authorization-server": ["GET"],
};

/** What an assistant connected without an app asks at the site itself (`connector-route.ts`). */
export function connectorTarget(path: string, method: string): boolean {
	return Object.hasOwn(connectorRoutes, path) && connectorRoutes[path].includes(method);
}

/** The stream of changes: it is passed on as it comes and has no time limit. */
export function isEventStream(parts: string[], method: string): boolean {
	return method === "GET" && parts.length === 3 && parts[0] === "workspaces" && parts[2] === "events";
}

/**
 * The refresh cookie is the only ambient credential, so a cookie route needs this site's Origin.
 * API requests carry a bearer token: from the browser they come with the Origin, from the tray app
 * and MCP clients without one.
 */
export function hasSafeOrigin(input: {
	method: string;
	target: "auth" | "backend";
	origin: string | null;
	appOrigin: string;
	authorization: string | null;
}): boolean {
	if (input.method === "GET" || input.method === "HEAD") return true;
	if (input.origin) return originOf(input.origin, "") === input.appOrigin;
	return input.target === "backend" && /^Bearer\s+\S+$/i.test(input.authorization || "");
}

/** Only the refresh cookie passes, re-scoped to this origin's auth path. */
export function safeRefreshCookie(header: string, secure: boolean): string | null {
	const [pair, ...attributes] = header.split(";").map(part => part.trim());
	if (pair.slice(0, pair.indexOf("=")) !== "auth_refresh") return null;
	const kept = attributes.filter(part => /^(max-age|expires)=/i.test(part));
	return [pair, "Path=/api/v1/auth", "HttpOnly", "SameSite=Lax", ...(secure ? ["Secure"] : []), ...kept].join("; ");
}
