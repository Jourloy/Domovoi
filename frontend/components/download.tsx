import {t} from "@/lib/language";
import type {Release} from "@/lib/releases";
import {CopyPrompt} from "./assistant-prompt";
import {Files} from "./landing-controls";
import {Title} from "./landing-title";
import styles from "./download.module.css";
import landing from "./landing.module.css";

export function Download({release}: {release: Release}) {
	return (
		<section id="download" className={`${landing.section} ${landing.duo}`} aria-labelledby="download-title">
			<div>
				<Title id="download-title">{t("Download Domovoi")}</Title>
				<p className={landing.lead}>
					{t("Choose the installer for your computer. The desktop app updates itself when your agents are idle.")}
				</p>
			</div>
			<div>
				<Files
					label={t("Domovoi {version}", {version: release.version})}
					files={release.downloads.map(({name, hint, href, size}) => ({name, hint, href, size: t("{size}\u00a0MB", {size: Math.round(size / 1e6)})}))}
				/>
				<p>
					{t("The macOS app isn’t notarized by Apple. If macOS blocks the first launch, go to System Settings → Privacy & Security and select Open Anyway.")}
				</p>
				{release.assistant ? (
					<section className={styles.assistant} aria-labelledby="assistant-title">
						<h3 id="assistant-title">{t("For your AI assistant")}</h3>
						<p>
							{t("ChatGPT with a computer of its own can work with your projects too. Send it this prompt: it will install its app and ask you for an invite. You make one in Settings → Assistants.")}
						</p>
						<CopyPrompt script={release.assistant} />
					</section>
				) : null}
			</div>
		</section>
	);
}
