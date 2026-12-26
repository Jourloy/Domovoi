"use client";

import {useCallback, useEffect, useId, useState} from "react";
import {Button} from "@/components/cast/button";
import {Spinner} from "@jourloy/00/ui/spinner";
import {Switch} from "@jourloy/00/ui/switch";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Telemetry} from "@/lib/api";
import {formatDate} from "@/lib/format";
import {t} from "@/lib/language";
import styles from "./app.module.css";
import own from "./server-settings.module.css";

/** For the admin of a server of their own: what it tells Domovoi about itself. */
export function ServerSettings() {
	const id = useId();
	const [data, setData] = useState<Telemetry | "failed" | null>(null);
	const [busy, setBusy] = useState(false);
	const load = useCallback(() => {
		api.telemetry().then(setData, () => setData("failed"));
	}, []);
	useEffect(load, [load]);

	if (data === null) {
		return (
			<p className={styles.muted} role="status">
				<Spinner aria-hidden="true" />{" "}{t("Loading server settings")}
			</p>
		);
	}
	if (data === "failed") {
		return (
			<div className={styles.stack}>
				<p className={styles.muted}>{t("Could not load the server settings.")}</p>
				<div>
					<Button variant="outline" onClick={load}>
						{t("Try again")}
					</Button>
				</div>
			</div>
		);
	}

	const change = async (enabled: boolean) => {
		setBusy(true);
		try {
			await api.setTelemetry(enabled);
			setData({...data, enabled});
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not save the setting.")), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	return (
		<section className={styles.stack} aria-labelledby={`${id}-title`}>
			<h3 id={`${id}-title`} className={styles.h3}>
				{t("Statistics for Domovoi")}
			</h3>
			<label className={own.row}>
				<Switch checked={data.enabled} disabled={busy} onCheckedChange={value => void change(value)} />
				{t("Send anonymous statistics")}
			</label>
			<p className={styles.muted}>
				{data.sent ? t("Once a day the server sends the numbers of the past day to domovoi.jourloy.com: how many issues were created and closed, which agents and models worked. The report has no titles, texts, names, emails or server address. The last report was for {date}.", {date: formatDate(data.sent)}) : t("Once a day the server sends the numbers of the past day to domovoi.jourloy.com: how many issues were created and closed, which agents and models worked. The report has no titles, texts, names, emails or server address. No reports sent yet.")}
			</p>
			<details className={own.details}>
				<summary className={own.summary}>{t("See the full report")}</summary>
				<pre className={own.report}>{JSON.stringify(data.report, null, 2)}</pre>
			</details>
		</section>
	);
}
