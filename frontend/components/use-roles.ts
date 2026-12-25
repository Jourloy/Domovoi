"use client";

import {useCallback, useEffect, useState} from "react";
import {api, type Roles} from "@/lib/api";
import {useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";

/** The roles of the workspace and its projects, read again when something changes; null until they are read and with an older API. */
export function useRoles(active = true): [Roles | null, () => Promise<void>] {
	const {slug} = useWorkspace();
	const [roles, setRoles] = useState<Roles | null>(null);
	const load = useCallback(async () => {
		if (active) await api.roles(slug).then(setRoles, () => undefined);
	}, [slug, active]);
	useEffect(() => void load(), [load]);
	useIssuesChanged(load);
	return [roles, load];
}
