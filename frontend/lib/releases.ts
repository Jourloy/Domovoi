/* The tray app's installers: version and files come from the update manifests in the releases on GitHub, see desktop/scripts/release.sh. */

export const REPOSITORY = "https://github.com/Jourloy/Domovoi";
export const SERVER_GUIDE = `${REPOSITORY}/blob/main/selfhost/README.md`;
const RELEASES = `${REPOSITORY}/releases`;

export type Download = {name: string; hint: string; href: string; size: number};
/** `assistant`: the script that installs the app for AI assistants, in releases that have it. */
export type Release = {version: string; downloads: Download[]; assistant?: string};

/** By it the app for AI assistants updates, see desktop/scripts/assistant.sh. */
const ASSISTANT = "assistant.json";

const targets = [
	{name: "Windows", hint: "x64", manifest: "latest.yml", file: /\.exe$/},
	{name: "macOS", hint: "Apple silicon", manifest: "latest-mac.yml", file: /arm64\.dmg$/},
	{name: "macOS", hint: "Intel", manifest: "latest-mac.yml", file: /x64\.dmg$/},
	{name: "Linux", hint: "AppImage, x64", manifest: "latest-linux.yml", file: /\.AppImage$/},
];

/** A server of one's own gives the app of its own version: a newer one could ask for more than this server can do. */
export function releaseUrl(version: string | undefined): string {
	return `${RELEASES}/${version ? `download/v${version}` : "latest/download"}`;
}

/** What the site offers, read from the manifests by name; null until every platform is published with one version. */
export function releaseFrom(manifests: Record<string, string>, base = releaseUrl(undefined)): Release | null {
	const version = /^version: (\S+)$/m.exec(manifests["latest.yml"] ?? "")?.[1];
	const downloads: Download[] = [];
	for (const {name, hint, manifest, file} of targets) {
		const text = manifests[manifest] ?? "";
		const found = [...text.matchAll(/^ {2}- url: (\S+)\n {4}sha512: \S+\n {4}size: (\d+)$/gm)].find(match => file.test(match[1]));
		if (!version || !found || !text.startsWith(`version: ${version}\n`)) return null;
		downloads.push({name, hint, href: new URL(found[1], `${base}/`).href, size: Number(found[2])});
	}
	if (!version) return null;
	const assistant = manifests[ASSISTANT]?.includes(`"version":"${version}"`) ? `${base}/assistant.sh` : undefined;
	return {version, downloads, assistant};
}

export async function getRelease(): Promise<Release | null> {
	const base = releaseUrl(process.env.DOMOVOI_VERSION);
	try {
		const names = [...new Set(targets.map(target => target.manifest)), ASSISTANT];
		const texts = await Promise.all(
			names.map(async name => {
				const response = await fetch(`${base}/${name}`, {next: {revalidate: 300}, signal: AbortSignal.timeout(10_000)});
				// Releases before it have no app for assistants.
				if (response.status === 404 && name === ASSISTANT) return [name, ""] as const;
				if (!response.ok) throw new Error(`${name}: ${response.status}`);
				return [name, await response.text()] as const;
			}),
		);
		return releaseFrom(Object.fromEntries(texts), base);
	} catch (cause) {
		console.error("The release manifests could not be read:", cause);
		return null;
	}
}
