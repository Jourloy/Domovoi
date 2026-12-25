"use client";

import {MeasurementsPage} from "@/components/measurements";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Measurements")} · Domovoi`}</title>
			<MeasurementsPage />
		</>
	);
}
