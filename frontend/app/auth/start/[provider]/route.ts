import {NextRequest, NextResponse} from "next/server";
import {originOf, selfHosted} from "@/lib/proxy-policy";

const providers = new Set(["google", "apple", "telegram"]);

/**
 * The hosted site only: sends the browser to its sign-in service to sign in with a provider. It comes back to /login
 * with `authCode` (or `authError`); the address is read at run time, not baked into the build.
 */
export function GET(request: NextRequest, {params}: {params: Promise<{provider: string}>}) {
	return params.then(({provider}) => {
		const app = originOf(process.env.APP_ORIGIN, "http://localhost:3036");
		if (selfHosted() || !providers.has(provider)) return NextResponse.redirect(`${app}/login?authError=method_disabled`, 303);
		const auth = originOf(process.env.AUTH_PUBLIC_URL, app);
		const next = request.nextUrl.searchParams.get("next");
		const returnTo = new URL("/login", app);
		if (next && next.startsWith("/") && !next.startsWith("//")) returnTo.searchParams.set("next", next);
		const start = new URL(`/api/v1/auth/oauth/${provider}/start`, auth);
		start.searchParams.set("projectCode", process.env.AUTH_PROJECT_CODE || "domovoi");
		start.searchParams.set("returnTo", returnTo.toString());
		return NextResponse.redirect(start.toString(), 303);
	});
}
