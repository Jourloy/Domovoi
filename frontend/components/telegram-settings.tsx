"use client";

import {useCallback, useEffect, useId, useState} from "react";
import {Button, buttonCast, buttonVariants} from "@jourloy/00/cast/button";
import {Switch} from "@jourloy/00/ui/switch";
import {toast} from "@jourloy/00/ui/toast";
import {ApiError, api, errorText, type TelegramSettings as Settings} from "@/lib/api";
import {t} from "@/lib/language";
import styles from "./app.module.css";

const CHECK_MS = 3000;

/** Notifications about what waits for the person. Pressing Start in the bot connects it; the page only watches for that. */
export function TelegramSettings() {
	const id = useId();
	const [settings, setSettings] = useState<Settings | null>(null);
	const [failed, setFailed] = useState(false);
	/** The link to the bot, while Start has not been pressed. */
	const [link, setLink] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const load = useCallback(async () => {
		try {
			setSettings(await api.telegram());
			setFailed(false);
		} catch (cause) {
			// An API older than this page has no bot.
			setFailed(!(cause instanceof ApiError && cause.status === 404));
		}
	}, []);
	useEffect(() => {
		void load();
	}, [load]);

	const connected = typeof settings?.account === "string";
	useEffect(() => {
		if (!link) return;
		if (connected) {
			setLink(null);
			toast.add({title: t("Telegram connected")});
			return;
		}
		const timer = setInterval(() => void api.telegram().then(setSettings, () => undefined), CHECK_MS);
		return () => clearInterval(timer);
	}, [link, connected]);

	const act = async (work: () => Promise<void>, fallback: string) => {
		setBusy(true);
		try {
			await work();
		} catch (cause) {
			toast.add({title: errorText(cause, fallback), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	const connect = () => {
		// Opened by the click itself: browsers block a window that opens after a request.
		const tab = window.open("", "_blank");
		void act(async () => {
			try {
				const {url} = await api.connectTelegram();
				setLink(url);
				if (tab) {
					tab.opener = null;
					tab.location.href = url;
				}
			} catch (cause) {
				tab?.close();
				throw cause;
			}
		}, t("Could not get a link to the bot."));
	};

	if (failed) {
		return (
			<section className={styles.form} aria-labelledby={id}>
				<h3 id={id} className={styles.h3}>
					{t("Telegram notifications")}
				</h3>
				<p className={styles.muted}>{t("Could not load the setting.")}</p>
				<div>
					<Button variant="outline" onClick={() => void load()}>
						{t("Try again")}
					</Button>
				</div>
			</section>
		);
	}
	if (!settings?.available) return null;
	return (
		<section className={styles.form} aria-labelledby={id}>
			<h3 id={id} className={styles.h3}>
				{t("Telegram notifications")}
			</h3>
			<p className={styles.muted}>
				{t("The bot writes to you when your decision is needed: to answer an agent or review a video, a 3D model, an article, or a project. The message has the issue number and title. When agents finish your project, you get a link to the issue with the result. If a project has scheduled measurements, the bot also tells you when metrics get worse.")}
			</p>
			{connected ? (
				<>
					<div className={styles.rowMain}>
						<Switch
							id={`${id}-on`}
							checked={settings.enabled}
							disabled={busy}
							onCheckedChange={enabled =>
								void act(async () => setSettings(await api.setTelegram(enabled)), t("Could not save the setting."))
							}
						/>
						<label htmlFor={`${id}-on`}>{t("Send notifications")}</label>
					</div>
					<div className={styles.rowMain}>
						<span className={styles.muted}>{settings.account ? t("Connected: {account}", {account: settings.account}) : t("Telegram connected")}</span>
						<Button
							variant="outline"
							size="sm"
							disabled={busy}
							onClick={() =>
								void act(async () => {
									await api.disconnectTelegram();
									await load();
								}, t("Could not disconnect Telegram."))
							}
						>
							{t("Disconnect")}
						</Button>
					</div>
				</>
			) : link ? (
				<>
					<p role="status">{t("Press Start in the bot. The link works for 15 minutes.")}</p>
					<div className={styles.chips}>
						<a {...buttonCast({variant: "outline"})} className={buttonVariants({variant: "outline"})} href={link} target="_blank" rel="noreferrer">
							{t("Open bot")}
						</a>
						<Button variant="ghost" onClick={() => setLink(null)}>
							{t("Cancel")}
						</Button>
					</div>
				</>
			) : (
				<div>
					<Button variant="outline" disabled={busy} aria-busy={busy || undefined} onClick={connect}>
						{t("Connect Telegram")}
					</Button>
				</div>
			)}
		</section>
	);
}
