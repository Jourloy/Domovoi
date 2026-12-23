"use client";

import {useParams} from "next/navigation";
import {AnalysisPage} from "@/components/analyses";

export default function Page() {
	const {id} = useParams<{id: string}>();
	return <AnalysisPage key={id} id={id} />;
}
