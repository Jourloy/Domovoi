import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const security = [
	{key: "X-Robots-Tag", value: "noindex, nofollow, noarchive"},
	{key: "X-Content-Type-Options", value: "nosniff"},
	{key: "Referrer-Policy", value: "no-referrer"},
	{key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"},
];

export default {
	output: "standalone",
	outputFileTracingRoot: root,
	transpilePackages: ["@jourloy/00"],
	turbopack: {root},
	poweredByHeader: false,
	async headers() {
		return [
			{source: "/:path*", headers: security},
			...["/:language/w/:path*", "/:language/admin", "/:language/login", "/:language/onboarding", "/:language/connect", "/:language/oauth/:path*", "/:language/invite/:path*", "/:language/tripo/:path*", "/:language/meshy/:path*", "/auth/:path*", "/api/:path*"].map(source => ({
				source,
				headers: [{key: "Cache-Control", value: "no-store"}],
			})),
		];
	},
};
