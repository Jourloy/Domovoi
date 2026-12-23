"use client";

import {useCallback, useEffect, useId, useState} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Spinner} from "@jourloy/00/ui/spinner";
import {Switch} from "@jourloy/00/ui/switch";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Telemetry} from "@/lib/api";
import {formatDate} from "@/lib/format";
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
				<Spinner aria-hidden="true" /> Loading server settings
			</p>
		);
	}
	if (data === "failed") {
		return (
			<div className={styles.stack}>
				<p className={styles.muted}>Could not load the server settings.</p>
				<div>
					<Button variant="outline" onClick={load}>
						Try again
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
			toast.add({title: errorText(cause, "Could not save the setting."), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	return (
		<section className={styles.stack} aria-labelledby={`${id}-title`}>
			<h2 id={`${id}-title`} className={styles.h2}>
				Statistics for Domovoi
			</h2>
			<label className={own.row}>
				<Switch checked={data.enabled} disabled={busy} onCheckedChange={value => void change(value)} />
				Send anonymous statistics
			</label>
			<p className={styles.muted}>
				Once a day the server sends the numbers of the past day to domovoi.jourloy.com: how many issues were created and closed, which agents and
				models worked. The report has no titles, texts, names, emails or server address.
				{data.sent ? ` The last report was for ${formatDate(data.sent)}.` : " No reports sent yet."}
			</p>
			<details className={own.details}>
				<summary className={own.summary}>See the full report</summary>
				<pre className={own.report}>{JSON.stringify(data.report, null, 2)}</pre>
			</details>
		</section>
	);
}
