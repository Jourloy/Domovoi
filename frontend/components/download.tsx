import {DownloadIcon} from "lucide-react";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import type {Release} from "@/lib/releases";
import styles from "./download.module.css";
import landing from "./landing.module.css";

export function Download({release}: {release: Release}) {
	return (
		<section id="download" className={landing.split} aria-labelledby="download-title">
			<div>
				<h2 id="download-title">Download Domovoi</h2>
				<p className={landing.lead}>
					Choose the installer for your computer. The desktop app updates itself when your
					agents are idle.
				</p>
			</div>
			<div>
				<AtmosphereWindow title={`Domovoi ${release.version}`}>
					<ul className={styles.list}>
						{release.downloads.map(({name, hint, href, size}) => (
							<li key={href}>
								<a className={styles.row} href={href}>
									<span className={styles.name}>{name}</span>
									<span className={styles.meta}>{hint}</span>
									<span className={styles.meta}>{Math.round(size / 1e6)}&nbsp;MB</span>
									<span className={styles.action}>
										Download <DownloadIcon size={16} aria-hidden="true" />
									</span>
								</a>
							</li>
						))}
					</ul>
				</AtmosphereWindow>
				<p className={styles.note}>
					The macOS app isn’t notarized by Apple. If macOS blocks the first launch, go to
					System Settings → Privacy &amp; Security and select Open Anyway.
				</p>
			</div>
		</section>
	);
}
