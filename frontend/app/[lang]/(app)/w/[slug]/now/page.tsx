"use client";

import {NowPage} from "@/components/now";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Now")} · Domovoi`}</title>
			<NowPage />
		</>
	);
}
