import type {Metadata} from "next";
import {Suspense} from "react";
import {SignIn} from "@/components/sign-in";
import {PRODUCT_NAME} from "@/lib/format";
import {t} from "@/lib/language";
import {speakOnServer} from "@/lib/language/current.server";
import type {Language} from "@/lib/language/list";
import {selfHosted} from "@/lib/proxy-policy";

export async function generateMetadata({params}: {params: Promise<{lang: string}>}): Promise<Metadata> {
	speakOnServer((await params).lang as Language);
	return {title: {absolute: `${t("Sign in")} · ${PRODUCT_NAME}`}, robots: {index: false, follow: false}};
}
// The project code and the kind of the server are read from the environment at run time, not at build.
export const dynamic = "force-dynamic";

export default function LoginPage() {
	return (
		<Suspense>
			<SignIn projectCode={process.env.AUTH_PROJECT_CODE || "domovoi"} own={selfHosted()} />
		</Suspense>
	);
}
