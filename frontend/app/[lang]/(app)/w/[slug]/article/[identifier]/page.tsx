"use client";

import {useParams} from "next/navigation";
import {ArticleView} from "@/components/article-view";
import {Attachments} from "@/components/attachments";

export default function ArticlePage() {
	const {identifier} = useParams<{identifier: string}>();
	const id = decodeURIComponent(identifier).toUpperCase();
	return (
		<>
			<title>{`${id} · Domovoi`}</title>
			<Attachments key={id} identifier={id}>
				<ArticleView key={id} identifier={id} />
			</Attachments>
		</>
	);
}
