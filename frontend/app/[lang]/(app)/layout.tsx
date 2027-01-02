import type {ReactNode} from "react";
import {Session} from "@/components/session";

export default function SignedInLayout({children}: {children: ReactNode}) {
	return <Session>{children}</Session>;
}
