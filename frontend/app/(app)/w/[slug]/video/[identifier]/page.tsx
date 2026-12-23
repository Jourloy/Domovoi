"use client";

import {useParams} from "next/navigation";
import {Attachments} from "@/components/attachments";
import {VideoView} from "@/components/video-view";

export default function VideoPage() {
	const {identifier} = useParams<{identifier: string}>();
	const id = decodeURIComponent(identifier).toUpperCase();
	return (
		<>
			<title>{`${id} · Domovoi`}</title>
			<Attachments key={id} identifier={id}>
				<VideoView identifier={id} />
			</Attachments>
		</>
	);
}
