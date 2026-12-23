"use client";

import Link from "next/link";
import {usePathname} from "next/navigation";
import {useCallback, useEffect, useId, useState} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Spinner} from "@jourloy/00/ui/spinner";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type ServerUpdate} from "@/lib/api";
import {useSession} from "./session";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";
import own from "./server-update.module.css";

const SKIPPED = "domovoi_skipped_version";
const HOUR = 60 * 60 * 1000;

/** Over every page of a server of one's own, for its admin: a version is out. "Not now" hides it until the next one. */
export function ServerUpdateNotice() {
	const {me} = useSession();
	const ws = useWorkspace();
	const pathname = usePathname();
	const [latest, setLatest] = useState<string | null>(null);
	const mine = Boolean(me.selfHosted && me.admin);
	useEffect(() => {
		if (!mine) return;
		const check = () =>
			api.serverUpdate().then(
				update => setLatest(update.latest !== localStorage.getItem(SKIPPED) ? update.latest : null),
				() => {} // Nothing to tell: the settings show what is wrong.
			);
		void check();
		const timer = setInterval(check, HOUR);
		return () => clearInterval(timer);
	}, [mine]);

	const settings = `/w/${ws.slug}/settings`;
	if (!latest || pathname === settings) return null;
	return (
		<div className={own.notice} role="status">
			<p>Domovoi {latest} is out. Update the server?</p>
			<div className={own.actions}>
				<Button size="sm" nativeButton={false} render={<Link href={`${settings}?tab=server`} />}>
					Go to update
				</Button>
				<Button
					size="sm"
					variant="ghost"
					onClick={() => {
						localStorage.setItem(SKIPPED, latest);
						setLatest(null);
					}}
				>
					Not now
				</Button>
			</div>
		</div>
	);
}

/** The version of the server and the decision to update it. */
export function ServerUpdateSettings() {
	const id = useId();
	const [data, setData] = useState<ServerUpdate | "failed" | null>(null);
	const [asking, setAsking] = useState(false);
	const load = useCallback(() => {
		api.serverUpdate().then(setData, () => setData("failed"));
	}, []);
	useEffect(load, [load]);

	const running = data !== null && data !== "failed" && data.state === "running";
	const version = data !== null && data !== "failed" ? data.version : "";
	useEffect(() => {
		if (!running) return;
		const timer = setInterval(() => {
			api.serverUpdate().then(
				next => {
					if (next.version === version) setData(next);
					// This page came from the version before; the new one is there once everything has started.
					else if (next.state !== "running") window.location.reload();
				},
				() => {} // The server is starting again.
			);
		}, 3000);
		return () => clearInterval(timer);
	}, [running, version]);

	const update = async () => {
		setAsking(true);
		try {
			await api.updateServer();
			setData(current => (current && current !== "failed" ? {...current, state: "running"} : current));
		} catch (cause) {
			toast.add({title: errorText(cause, "Could not start the update."), type: "error"});
		} finally {
			setAsking(false);
		}
	};

	return (
		<section className={styles.stack} aria-labelledby={`${id}-title`}>
			<h2 id={`${id}-title`} className={styles.h2}>
				Server version
			</h2>
			{data === null ? (
				<p className={styles.muted} role="status">
					<Spinner aria-hidden="true" /> Checking for updates
				</p>
			) : data === "failed" ? (
				<>
					<p className={styles.muted}>Could not find out the server version.</p>
					<div>
						<Button variant="outline" onClick={load}>
							Try again
						</Button>
					</div>
				</>
			) : data.state === "running" ? (
				<p className={styles.muted} role="status">
					<Spinner aria-hidden="true" /> Updating the server. It will stop responding for a short while, then the page will open again.
				</p>
			) : !data.latest ? (
				<p className={styles.muted}>
					Version {data.version} is installed. {data.known ? "It is the latest one." : "Could not check for a newer one."}
				</p>
			) : (
				<>
					<p className={styles.muted}>
						Version {data.latest} is out, you have {data.version}. The server updates only when you decide to. Before the update it saves
						a copy of the database, then restarts. After that the apps on your computers will offer to update to the same version.
					</p>
					{data.state === "failed" ? (
						<p role="alert">The last update did not finish. Run it on the server with this command, it will show the reason:</p>
					) : data.button ? null : (
						<p className={styles.muted}>Run on the server:</p>
					)}
					{data.state === "failed" || !data.button ? <code className={own.command}>{data.command}</code> : null}
					{data.button ? (
						<div>
							<Button disabled={asking} onClick={() => void update()}>
								{data.state === "failed" ? "Try again" : `Update to ${data.latest}`}
							</Button>
						</div>
					) : null}
				</>
			)}
		</section>
	);
}
