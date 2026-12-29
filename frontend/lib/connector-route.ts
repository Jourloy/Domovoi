import {NextRequest, NextResponse} from "next/server";
import {connectorTarget, originOf} from "./proxy-policy";

/*
 * The addresses of the connector (backend/src/connector.rs) stand at the site itself: that is where MCP and OAuth clients look
 * for them. A token in the header is the whole access and no cookie goes on, so they are open to any origin.
 */

const BODY_LIMIT = 1024 * 1024;
const TIMEOUT_MS = 65_000;
const PASSED = ["authorization", "content-type", "user-agent", "mcp-protocol-version", "mcp-method", "mcp-name"];

function openHeaders(): Headers {
	return new Headers({
		"Cache-Control": "no-store",
		"Access-Control-Allow-Origin": "*",
		"Access-Control-Expose-Headers": "WWW-Authenticate",
	});
}

function reply(status: number, code: string, message: string) {
	return NextResponse.json({code, message}, {status, headers: openHeaders()});
}

export async function forwardConnector(request: NextRequest) {
	const path = request.nextUrl.pathname;
	const target = connectorTarget(path, request.method);
	if (!target) return reply(404, "not_found", "Not found.");
	const headers = new Headers({Accept: "application/json"});
	for (const key of PASSED) {
		const value = request.headers.get(key);
		if (value) headers.set(key, value);
	}
	let body: ArrayBuffer | undefined;
	if (request.method === "POST") {
		if (Number(request.headers.get("content-length") || 0) > BODY_LIMIT) return reply(413, "too_large", "The request is too large.");
		try {
			body = await request.arrayBuffer();
		} catch {
			return reply(400, "bad_request", "Could not read the request.");
		}
		if (body.byteLength > BODY_LIMIT) return reply(413, "too_large", "The request is too large.");
	}
	try {
		const upstream = await fetch(`${originOf(process.env.BACKEND_URL, "http://localhost:8099")}${path}`, {
			method: request.method,
			headers,
			body,
			cache: "no-store",
			redirect: "manual",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		const output = openHeaders();
		for (const key of ["content-type", "www-authenticate", "allow"]) {
			const value = upstream.headers.get(key);
			if (value) output.set(key, value);
		}
		const answer = await upstream.arrayBuffer();
		return new NextResponse(answer.byteLength ? answer : null, {status: upstream.status, headers: output});
	} catch {
		return reply(502, "internal", "The service is temporarily unavailable.");
	}
}

/** Clients that live in a page of a browser ask first. */
export function openConnector() {
	const headers = openHeaders();
	headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE");
	headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID");
	headers.set("Access-Control-Max-Age", "86400");
	return new NextResponse(null, {status: 204, headers});
}
