"use client";

import {Suspense} from "react";
import {ConnectPage} from "@/components/connect";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Connect the app")} · Domovoi`}</title>
			<Suspense>
				<ConnectPage />
			</Suspense>
		</>
	);
}
