"use client";

import {DownloadIcon} from "lucide-react";
import {useEffect, useState} from "react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@jourloy/00/cast/dialog";
import {t} from "@/lib/language";
import {loadRelease} from "@/lib/release-action";
import type {Release} from "@/lib/releases";
import {CopyPrompt} from "./assistant-prompt";
import styles from "./download.module.css";

/** The desktop app's installers, read when the dialog opens. */
export function DownloadDialog({open, onClose}: {open: boolean; onClose: () => void}) {
	const [release, setRelease] = useState<Release | null | undefined>(undefined);
	useEffect(() => {
		if (!open || release) return;
		let stale = false;
		setRelease(undefined);
		loadRelease().then(
			value => {
				if (!stale) setRelease(value);
			},
			() => {
				if (!stale) setRelease(null);
			}
		);
		return () => {
			stale = true;
		};
	}, [open, release]);

	return (
		<Dialog open={open} onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>
						{release ? t("Domovoi {version}", {version: release.version}) : t("The Domovoi app")}
					</DialogTitle>
					<DialogDescription>
						{t("Choose the installer for your computer. The app updates itself while the agents are idle.")}
					</DialogDescription>
				</DialogHeader>
				{release === undefined ? (
					<p className={styles.note}>{t("Loading the installers…")}</p>
				) : release === null ? (
					<p className={styles.note}>
						{t("Could not load the installers. Close this window and open it again.")}
					</p>
				) : (
					<>
						<ul className={styles.list}>
							{release.downloads.map(({name, hint, href, size}) => (
								<li key={href}>
									<a className={styles.row} href={href}>
										<span className={styles.name}>{name}</span>
										<span className={styles.meta}>{hint}</span>
										<span className={styles.meta}>
											{t("{size}\u00a0MB", {size: Math.round(size / 1e6)})}
										</span>
										<span className={styles.action}>
											{t("Download")}{" "}<DownloadIcon size={16} aria-hidden="true" />
										</span>
									</a>
								</li>
							))}
						</ul>
						<p className={styles.note}>
							{t("The macOS app is not notarized by Apple. If macOS does not let you open it the first time, go to System Settings → Privacy & Security and allow Domovoi in the Security section.")}
						</p>
						{release.assistant ? (
							<section className={styles.assistant} aria-labelledby="assistant-title">
								<h3 id="assistant-title">{t("For your AI assistant")}</h3>
								<p>
									{t("ChatGPT with a computer of its own can work with your projects too. Send it this prompt: it will install its app and ask you for an invite. You make one in Settings → Assistants.")}
								</p>
								<CopyPrompt script={release.assistant} variant="outline" />
							</section>
						) : null}
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
