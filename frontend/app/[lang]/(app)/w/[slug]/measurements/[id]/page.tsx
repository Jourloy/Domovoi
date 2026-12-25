"use client";

import {useParams} from "next/navigation";
import {ProjectMeasurementsPage} from "@/components/measurements";

export default function Page() {
	const {id} = useParams<{id: string}>();
	return <ProjectMeasurementsPage key={id} id={id} />;
}
