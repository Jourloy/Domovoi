import {DownloadIcon} from "lucide-react";
import {atmosphereDropGroupProps, atmosphereDropProps, atmosphereSkyProps} from "@jourloy/00/components/AtmosphereMerge";
import {t} from "@/lib/language";
import type {Release} from "@/lib/releases";
import landing from "./landing.module.css";
import styles from "./landing-sections.module.css";

export function Download({release}: {release: Release}) {
	return (
		<section {...atmosphereSkyProps("noon")} id="download" className={`${landing.section} ${landing.duo}`} aria-labelledby="download-title">
			<div>
				<h2 className={landing.title} id="download-title">
					{t("Download Domovoi")}
				</h2>
				<p className={landing.lead}>
					{t("Choose the installer for your computer. The desktop app updates itself when your agents are idle.")}
				</p>
			</div>
			<div>
				<ul {...atmosphereDropGroupProps(34)} className={styles.files} aria-label={t("Domovoi {version}", {version: release.version})}>
					{release.downloads.map(({name, hint, href, size}) => (
						<li key={href}>
							<a {...atmosphereDropProps()} href={href}>
								<strong>{name}</strong>
								<span>{hint}</span>
								<span>
									{t("{size}\u00a0MB", {size: Math.round(size / 1e6)})}{" "}<DownloadIcon size={18} aria-label={t("Download")} />
								</span>
							</a>
						</li>
					))}
				</ul>
				<p>
					{t("The macOS app isn’t notarized by Apple. If macOS blocks the first launch, go to System Settings → Privacy & Security and select Open Anyway.")}
				</p>
			</div>
		</section>
	);
}
