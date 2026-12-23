import type {Metadata} from "next";
import type {ReactNode} from "react";
import {AtmosphereTheme} from "@jourloy/00/components/AtmosphereTheme";
import {Toaster} from "@jourloy/00/ui/toast";
import {Document} from "@/components/document";
import {ThemeProvider} from "@/components/theme-provider";
import {PRODUCT_NAME} from "@/lib/format";
import "./globals.css";

/* No title here: screens inside the app set their own with <title>, and a metadata title would win over it. */
export const metadata: Metadata = {
	description: "An issue tracker where coding agents work alongside people.",
	applicationName: PRODUCT_NAME,
	robots: {index: false, follow: false, noarchive: true},
};

export default function RootLayout({children}: {children: ReactNode}) {
	return (
		<Document>
			<body>
				<ThemeProvider>
					<AtmosphereTheme className="domovoi-theme" cardMaterial="paper">
						<Toaster labels={{viewport: "Notifications", close: "Close notification", success: "Success", info: "Information", warning: "Warning", error: "Error", loading: "Loading"}}>{children}</Toaster>
					</AtmosphereTheme>
				</ThemeProvider>
			</body>
		</Document>
	);
}
