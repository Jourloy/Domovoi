import {NewAnalysis} from "@/components/analysis-wizard";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("New analysis")} · Domovoi`}</title>
			<NewAnalysis />
		</>
	);
}
