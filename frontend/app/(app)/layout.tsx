import type {Metadata} from "next";
import type {ReactNode} from "react";
import {Session} from "@/components/session";

export const metadata: Metadata = {robots: {index: false, follow: false}};

export default function SignedInLayout({children}: {children: ReactNode}) {
	return <Session>{children}</Session>;
}
