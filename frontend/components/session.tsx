"use client";

import {createContext, useCallback, useContext, useEffect, useState, type ReactNode} from "react";
import {Button} from "@/components/cast/button";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {LoadingScreen} from "@jourloy/00/ui/loading-screen";
import {usePathname, useRouter} from "@/components/navigation";
import {ApiError, api, refreshSession, type Me} from "@/lib/api";
import {PRODUCT_NAME} from "@/lib/format";
import {t} from "@/lib/language";
import {withoutLanguage} from "@/lib/language/list";
import styles from "./app.module.css";

type SessionValue = {
	me: Me;
	/** Reads the profile and the list of workspaces again after one of them changed. */
	reloadMe: () => Promise<Me>;
	signOut: () => Promise<void>;
};
const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
	const value = useContext(SessionContext);
	if (!value) throw new Error("useSession outside of Session");
	return value;
}

/** Restores the session from the refresh cookie; without one leads to the sign-in and back. */
export function Session({children}: {children: ReactNode}) {
	const router = useRouter();
	const pathname = usePathname();
	const [state, setState] = useState<Me | "loading" | "failed">("loading");

	const reloadMe = useCallback(async () => {
		const me = await api.me();
		setState(me);
		return me;
	}, []);

	const signOut = useCallback(async () => {
		try {
			await api.logout();
		} finally {
			router.replace("/login");
		}
	}, [router]);

	const load = useCallback(async () => {
		setState("loading");
		try {
			await refreshSession();
			setState(await api.me());
		} catch (cause) {
			if (cause instanceof ApiError && [400, 401, 403].includes(cause.status)) {
				router.replace(`/login?next=${encodeURIComponent(withoutLanguage(window.location.pathname) + window.location.search)}`);
			} else {
				setState("failed");
			}
		}
	}, [router]);

	useEffect(() => {
		void load();
	}, [load]);

	// A person without a name or a workspace finishes the onboarding first.
	useEffect(() => {
		if (typeof state !== "object") return;
		const unfinished = !state.user.name.trim() || state.workspaces.length === 0;
		if (unfinished && pathname.startsWith("/w/")) router.replace("/onboarding");
	}, [state, pathname, router]);

	if (state === "loading") return <LoadingScreen name={PRODUCT_NAME} word={t("Loading")} title={t("Loading")} description={t("Checking your session.")} />;
	if (state === "failed") {
		return (
			<main className={styles.center}>
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{t("Could not open Domovoi")}</EmptyTitle>
						<EmptyDescription>{t("The service did not respond. Your data has not changed.")}</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button onClick={() => void load()}>{t("Try again")}</Button>
					</EmptyContent>
				</Empty>
			</main>
		);
	}
	return <SessionContext.Provider value={{me: state, reloadMe, signOut}}>{children}</SessionContext.Provider>;
}
