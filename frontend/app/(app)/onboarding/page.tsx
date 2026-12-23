"use client";

import {Suspense} from "react";
import {OnboardingPage} from "@/components/onboarding";

export default function Page() {
	return (
		<>
			<title>Get started · Domovoi</title>
			<Suspense>
				<OnboardingPage />
			</Suspense>
		</>
	);
}
