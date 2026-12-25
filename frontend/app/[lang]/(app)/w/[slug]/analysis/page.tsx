import {Analyses} from "@/components/analyses";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Analysis")} · Domovoi`}</title>
			<Analyses />
		</>
	);
}
