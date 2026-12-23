"use server";

import {getRelease, type Release} from "./releases";

/** The installers for the signed-in menu: its layout runs in the browser, and the manifests are read on the server. */
export async function loadRelease(): Promise<Release | null> {
	return getRelease();
}
