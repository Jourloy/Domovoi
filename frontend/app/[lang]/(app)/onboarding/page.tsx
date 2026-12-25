"use client";

import {Suspense} from "react";
import {OnboardingPage} from "@/components/onboarding";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Get started")} · Domovoi`}</title>
			<Suspense>
				<OnboardingPage />
			</Suspense>
		</>
	);
}
