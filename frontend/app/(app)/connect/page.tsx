"use client";

import {Suspense} from "react";
import {ConnectPage} from "@/components/connect";

export default function Page() {
	return (
		<>
			<title>Connect the app · Domovoi</title>
			<Suspense>
				<ConnectPage />
			</Suspense>
		</>
	);
}
