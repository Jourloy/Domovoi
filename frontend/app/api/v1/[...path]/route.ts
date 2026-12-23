import {NextRequest, NextResponse} from "next/server";
import {allowedTarget, hasSafeOrigin, isBugReport, isEventStream, isPaymentEvent, isServerReport, originOf, safeRefreshCookie, selfHosted} from "@/lib/proxy-policy";

/*
 * The only way from the browser, the Domovoi tray app and MCP clients to the services: the Domovoi API and, on
 * the hosted site, its sign-in service for the session. Upstream addresses stay on the server.
 */

const BODY_LIMIT = 256 * 1024;
const TIMEOUT_MS = 60_000;
const appOrigin = () => originOf(process.env.APP_ORIGIN, "http://localhost:3036");

function responseHeaders(): Headers {
	return new Headers({
		"Cache-Control": "no-store",
		"X-Robots-Tag": "noindex, nofollow, noarchive",
		"Referrer-Policy": "no-referrer",
	});
}

function reply(status: number, code: string, message: string) {
	return NextResponse.json({code, message}, {status, headers: responseHeaders()});
}

/** Games and sites send bugs from their own pages, so the answer is open to any origin. */
function openToAll(headers: Headers) {
	headers.set("Access-Control-Allow-Origin", "*");
	headers.set("Access-Control-Allow-Methods", "POST");
	headers.set("Access-Control-Allow-Headers", "Content-Type");
	headers.set("Access-Control-Max-Age", "86400");
}

async function handler(request: NextRequest, context: {params: Promise<{path: string[]}>}) {
	const {path} = await context.params;
	const response = await forward(request, path);
	if (isBugReport(path, request.method)) openToAll(response.headers);
	return response;
}

async function forward(request: NextRequest, path: string[]) {
	const target = allowedTarget(path, request.method, selfHosted());
	if (!target) return reply(404, "not_found", "Not found.");
	const safe = isBugReport(path, request.method) || isPaymentEvent(path, request.method) || isServerReport(path, request.method) || hasSafeOrigin({
		method: request.method,
		target,
		origin: request.headers.get("origin"),
		appOrigin: appOrigin(),
		authorization: request.headers.get("authorization"),
	});
	if (!safe) return reply(403, "forbidden", "Request rejected.");

	const host =
		target === "auth" && !selfHosted()
			? originOf(process.env.AUTH_BACKEND_HOST, "")
			: originOf(process.env.BACKEND_URL, "http://localhost:8099");
	const query = target === "backend" ? request.nextUrl.search : "";
	const url = `${host}/api/v1/${path.map(encodeURIComponent).join("/")}${query}`;
	const headers = new Headers({Accept: "application/json"});
	for (const key of ["authorization", "content-type", "user-agent", "mcp-protocol-version", "mcp-session-id"]) {
		const value = request.headers.get(key);
		if (value) headers.set(key, value);
	}
	const eventKey = request.headers.get("x-api-key");
	if (eventKey && isPaymentEvent(path, request.method)) headers.set("x-api-key", eventKey);
	if (target === "auth") {
		const refresh = request.cookies.get("auth_refresh")?.value;
		if (refresh) headers.set("Cookie", `auth_refresh=${refresh}`);
		headers.set("Origin", appOrigin());
		headers.delete("authorization");
	}

	let body: ArrayBuffer | undefined;
	if (request.method !== "GET" && request.method !== "HEAD") {
		// A bug report carries up to three screenshots in base64.
		const limit = isBugReport(path, request.method) ? 24 * 1024 * 1024 : BODY_LIMIT;
		if (Number(request.headers.get("content-length") || 0) > limit) {
			return reply(413, "too_large", "The request is too large.");
		}
		try {
			body = await request.arrayBuffer();
		} catch {
			return reply(400, "bad_request", "Could not read the request.");
		}
		if (body.byteLength > limit) return reply(413, "too_large", "The request is too large.");
	}

	const stream = isEventStream(path, request.method);
	let upstream: Response;
	try {
		upstream = await fetch(url, {
			method: request.method,
			headers,
			body,
			cache: "no-store",
			redirect: "manual",
			signal: stream ? request.signal : AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch {
		return reply(502, "internal", "The service is temporarily unavailable.");
	}

	const output = responseHeaders();
	const type = upstream.headers.get("content-type");
	if (type) output.set("content-type", type);
	if (target === "auth") {
		for (const cookie of upstream.headers.getSetCookie()) {
			const safeCookie = safeRefreshCookie(cookie, appOrigin().startsWith("https:"));
			if (safeCookie) output.append("set-cookie", safeCookie);
		}
	}
	if (stream && upstream.ok) return new NextResponse(upstream.body, {headers: output});
	if (upstream.status === 204) return new NextResponse(null, {status: 204, headers: output});
	try {
		return new NextResponse(await upstream.arrayBuffer(), {status: upstream.status, headers: output});
	} catch {
		return reply(504, "internal", "The service did not respond in time.");
	}
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;

export async function OPTIONS(_request: NextRequest, context: {params: Promise<{path: string[]}>}) {
	const {path} = await context.params;
	if (!isBugReport(path, "POST")) return reply(404, "not_found", "Not found.");
	const headers = responseHeaders();
	openToAll(headers);
	return new NextResponse(null, {status: 204, headers});
}
