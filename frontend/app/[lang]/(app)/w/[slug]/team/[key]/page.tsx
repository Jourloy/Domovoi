import {redirect} from "next/navigation";

/** Teams are gone: their pages showed every issue of the workspace. */
export default async function TeamPage({params}: {params: Promise<{lang: string; slug: string}>}) {
	const {lang, slug} = await params;
	redirect(`/${lang}/w/${encodeURIComponent(slug)}/issues`);
}
