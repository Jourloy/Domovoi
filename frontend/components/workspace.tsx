"use client";

import {createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode} from "react";
import {Button} from "@/components/cast/button";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {LoadingScreen} from "@jourloy/00/ui/loading-screen";
import {Link} from "@/components/navigation";
import {ApiError, api, type Bootstrap, type Member, type Project, type Status} from "@/lib/api";
import {defaultAppearance, type Appearance} from "@/lib/appearance";
import {PRODUCT_NAME} from "@/lib/format";
import {t} from "@/lib/language";
import {rememberWorkspace} from "@/lib/routes";
import styles from "./app.module.css";

export type WorkspaceValue = Bootstrap & {
	slug: string;
	pageProject: Project | undefined;
	setPageProjectId: (id: string | undefined) => void;
	/** Reads statuses, members, labels and projects again after one of them changed. */
	reload: () => Promise<void>;
	saveAppearance: (look: Appearance) => Promise<void>;
	pinProject: (id: string, pinned: boolean) => Promise<void>;
	status: (id: string) => Status | undefined;
	member: (id: string) => Member | undefined;
	/** Changes the workspace: statuses, members, invitations, agents. */
	isOwner: boolean;
	/** Signed in as a person, not as an agent key. */
	isHuman: boolean;
};

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

/** The sample portraits on the sign-in page have no workspace. */
export function useAppearance(id: string) {
	return useContext(WorkspaceContext)?.appearances?.[id] ?? defaultAppearance;
}

export function useWorkspace(): WorkspaceValue {
	const value = useContext(WorkspaceContext);
	if (!value) throw new Error("useWorkspace outside of Workspace");
	return value;
}

/** Detail links contain only the record id. Its own project drives the menu until this page closes. */
export function usePageProject(id: string | undefined, enabled = true) {
	const {setPageProjectId} = useWorkspace();
	useLayoutEffect(() => {
		// An issue opened beside a list leaves the project of the page as it is.
		if (!enabled) return;
		setPageProjectId(id);
		return () => setPageProjectId(undefined);
	}, [id, enabled, setPageProjectId]);
}

export function Workspace({slug, children}: {slug: string; children: ReactNode}) {
	const [pageProjectId, setPageProjectId] = useState<string>();
	const [state, setState] = useState<Bootstrap | "loading" | "missing" | "failed">("loading");

	const reload = useCallback(async () => {
		setState(await api.bootstrap(slug));
	}, [slug]);

	const load = useCallback(async () => {
		setState("loading");
		try {
			setState(await api.bootstrap(slug));
			rememberWorkspace(slug);
		} catch (cause) {
			setState(cause instanceof ApiError && cause.status === 404 ? "missing" : "failed");
		}
	}, [slug]);

	useEffect(() => {
		void load();
	}, [load]);

	const value = useMemo<WorkspaceValue | null>(() => {
		if (typeof state !== "object") return null;
		return {
			...state,
			slug,
			pageProject: state.projects.find(project => project.id === pageProjectId),
			setPageProjectId,
			reload,
			saveAppearance: async look => {
				const saved = await api.saveAppearance(look);
				setState(current =>
					typeof current === "object"
						? {...current, appearances: {...current.appearances, [state.viewer.id]: saved}}
						: current
				);
			},
			pinProject: async (id, pinned) => {
				await api.pinProject(slug, id, pinned);
				setState(current => {
					if (typeof current !== "object") return current;
					const others = (current.pinned ?? []).filter(item => item !== id);
					return {...current, pinned: pinned ? [...others, id] : others};
				});
			},
			status: id => state.statuses.find(status => status.id === id),
			member: id => state.members.find(member => member.id === id),
			isOwner: state.role === "owner",
			isHuman: state.viewer.kind === "human",
		};
	}, [state, slug, reload, pageProjectId]);

	if (state === "loading") return <LoadingScreen name={PRODUCT_NAME} word={t("Loading")} title={t("Loading")} description={t("Opening the workspace.")} />;
	if (state === "missing" || state === "failed") {
		return (
			<main className={styles.center}>
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{state === "missing" ? t("Workspace not found") : t("Could not open the workspace")}</EmptyTitle>
						<EmptyDescription>
							{state === "missing"
								? t("The address has changed, or you have not been invited to this workspace yet.")
								: t("The service did not respond. Your data has not changed.")}
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						{state === "failed" ? <Button onClick={() => void load()}>{t("Try again")}</Button> : null}
						<Button variant="outline" nativeButton={false} render={<Link href="/onboarding" />}>
							{t("Go to my workspaces")}
						</Button>
					</EmptyContent>
				</Empty>
			</main>
		);
	}
	return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
