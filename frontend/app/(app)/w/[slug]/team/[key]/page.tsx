import {redirect} from "next/navigation";

/** Teams are gone: their pages showed every issue of the workspace. */
export default async function TeamPage({params}: {params: Promise<{slug: string}>}) {
	const {slug} = await params;
	redirect(`/w/${encodeURIComponent(slug)}/issues`);
}
