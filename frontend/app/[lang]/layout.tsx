import type {Metadata} from "next";
import {notFound} from "next/navigation";
import type {ReactNode} from "react";
import {AtmosphereTheme} from "@jourloy/00/components/AtmosphereTheme";
import {Toaster} from "@jourloy/00/ui/toast";
import {Cursor} from "@/components/cursor";
import {Document} from "@/components/document";
import {Speaker} from "@/components/languages";
import {ThemeProvider} from "@/components/theme-provider";
import {PRODUCT_NAME} from "@/lib/format";
import {t} from "@/lib/language";
import {speakOnServer} from "@/lib/language/current.server";
import {isLanguage, languageCodes} from "@/lib/language/list";
import "../globals.css";

type Props = {params: Promise<{lang: string}>};

export const generateStaticParams = () => languageCodes.map(lang => ({lang}));

/* No title here: screens inside the app set their own with <title>, and a metadata title would win over it. */
export async function generateMetadata({params}: Props): Promise<Metadata> {
	const {lang} = await params;
	if (!isLanguage(lang)) notFound();
	speakOnServer(lang);
	return {
		description: t("An issue tracker where coding agents work alongside people."),
		applicationName: PRODUCT_NAME,
		robots: {index: false, follow: false, noarchive: true},
	};
}

export default async function RootLayout({children, params}: Props & {children: ReactNode}) {
	const {lang} = await params;
	if (!isLanguage(lang)) notFound();
	speakOnServer(lang);
	return (
		<Document language={lang}>
			<body>
				<Speaker language={lang}>
					<ThemeProvider>
						<AtmosphereTheme className="domovoi-theme" cardMaterial="paper">
							<Toaster labels={{viewport: t("Notifications"), close: t("Close notification"), success: t("Success"), info: t("Information"), warning: t("Warning"), error: t("Error"), loading: t("Loading")}}>{children}</Toaster>
							<Cursor />
						</AtmosphereTheme>
					</ThemeProvider>
				</Speaker>
			</body>
		</Document>
	);
}
