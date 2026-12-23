import {NextResponse} from "next/server";
import {originOf, selfHosted} from "@/lib/proxy-policy";

/** The landing page is about the product: a server of one's own opens with the sign-in instead. */
export function proxy() {
	if (!selfHosted()) return NextResponse.next();
	return NextResponse.redirect(new URL("/login", originOf(process.env.APP_ORIGIN, "http://localhost:3036")), 307);
}

export const config = {matcher: ["/"]};
