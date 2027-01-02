import {NextResponse, type NextRequest} from "next/server";
import {LANGUAGE_COOKIE, languageOf, preferredLanguage, withLanguage, withoutLanguage} from "@/lib/language/list";
import {originOf, selfHosted} from "@/lib/proxy-policy";

/**
 * Every page has its language in the address. Links from elsewhere have none — the desktop app, Telegram, invites, returns
 * from outside services — and lead to the language of whoever opens them: of the last page they read here or of the browser.
 * The landing page is about the product: a server of one's own opens with the sign-in instead.
 */
export function proxy(request: NextRequest) {
	const {pathname, search} = request.nextUrl;
	const path = withoutLanguage(pathname);
	const target = selfHosted() && path === "/" ? "/login" : path;
	const spoken = languageOf(pathname);
	const last = request.cookies.get(LANGUAGE_COOKIE)?.value;
	if (spoken && target === path) {
		const response = NextResponse.next();
		if (spoken !== last) response.cookies.set(LANGUAGE_COOKIE, spoken, {maxAge: 365 * 24 * 3600, sameSite: "lax"});
		return response;
	}
	const language = spoken ?? preferredLanguage(last, request.headers.get("accept-language"));
	const response = NextResponse.redirect(new URL(withLanguage(target, language) + search, originOf(process.env.APP_ORIGIN, "http://localhost:3036")), 307);
	response.headers.set("Vary", "Accept-Language, Cookie");
	return response;
}

/** Not the API, the start of a sign-in with a provider, what assistants connect through (`connector-route.ts`), pictures and the
 * documentation for AI agents (`public/llms.txt`, `public/docs`). */
export const config = {matcher: ["/((?!api/|auth/|mcp$|oauth/(?:token|register|revoke)$|\\.well-known/|_next/|desktop/|docs/|llms\\.txt$|[\\w-]+\\.(?:ico|png|svg)$).*)"]};
