"use client";

import {useEffect, useRef, useState} from "react";
import {Link, useRouter} from "@/components/navigation";
import {api, errorText} from "@/lib/api";
import styles from "@/components/app.module.css";
import {t} from "@/lib/language";

export default function Page() {
	const router = useRouter();
	const started = useRef(false);
	const [error, setError] = useState("");
	const [back, setBack] = useState("/");
	useEffect(() => {
		if (started.current) return;
		started.current = true;
		const params = new URLSearchParams(location.search);
		history.replaceState(history.state, "", location.pathname);
		const state = params.get("state");
		const code = params.get("code");
		const key = "domovoi:youtube:" + state;
		const slug = state && sessionStorage.getItem(key);
		sessionStorage.removeItem(key);
		if (!slug) {
			setError(t("Could not verify the connection. Start again in the workspace settings."));
			return;
		}
		const path = "/w/" + encodeURIComponent(slug) + "/settings?tab=channels";
		setBack(path);
		if (!code) {
			setError(t("Connection canceled."));
			return;
		}
		api.youtubeConnect(slug, state, code)
			.then(() => router.replace(path))
			.catch(cause => setError(errorText(cause, t("Could not connect the channel."))));
	}, [router]);
	return (
		<main className={styles.center}>
			<section className={styles.form}>
				<h1 className={styles.h2}>YouTube</h1>
				{error ? (
					<>
						<p role="alert">{error}</p>
						<Link href={back}>{t("Back to Domovoi")}</Link>
					</>
				) : (
					<p role="status">{t("Connecting the channel…")}</p>
				)}
			</section>
		</main>
	);
}
