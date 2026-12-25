import {redirect} from "next/navigation";

export default async function WorkspaceHome({params}: {params: Promise<{lang: string; slug: string}>}) {
	const {lang, slug} = await params;
	redirect(`/${lang}/w/${encodeURIComponent(slug)}/my`);
}
