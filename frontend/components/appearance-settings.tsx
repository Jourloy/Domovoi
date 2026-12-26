"use client";

import {ImageUpIcon} from "lucide-react";
import {useRef, useState} from "react";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {FieldError} from "@jourloy/00/ui/field";
import {ToggleGroup, ToggleGroupItem} from "@jourloy/00/ui/toggle-group";
import {toast} from "@jourloy/00/ui/toast";
import {errorText} from "@/lib/api";
import {portraits, themes, thumbnail, type Appearance} from "@/lib/appearance";
import {t} from "@/lib/language";
import {CommentSurface, Landscape} from "./comment-surface";
import {PersonMark} from "./person-mark";
import {useAppearance, useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./appearance-settings.module.css";
import surface from "./comment-surface.module.css";
import issue from "./issue.module.css";
import markdown from "./markdown.module.css";

const formats = ["image/jpeg", "image/png", "image/webp"];

export function AppearanceSettings() {
	const {viewer, saveAppearance} = useWorkspace();
	const saved = useAppearance(viewer.id);
	const [draft, setDraft] = useState<Appearance | null>(null);
	const [busy, setBusy] = useState(false);
	const [uploadError, setUploadError] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const look = draft ?? saved;
	const changed =
		look.avatar !== saved.avatar || look.theme !== saved.theme || (look.theme !== "plain" && look.animated !== saved.animated);

	const upload = async (file: File) => {
		if (!formats.includes(file.type) || file.size > 10 * 1024 * 1024) {
			setUploadError(t("Choose a JPG, PNG, or WebP up to 10 MB."));
			return;
		}
		setBusy(true);
		setUploadError("");
		try {
			const avatar = await thumbnail(file);
			setDraft({...look, avatar});
		} catch {
			setUploadError(t("Could not open the image. Choose another file."));
		} finally {
			setBusy(false);
		}
	};

	const save = async () => {
		setBusy(true);
		setUploadError("");
		try {
			await saveAppearance(look);
			setDraft(null);
			toast.add({title: t("Appearance saved")});
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not save the appearance. Try again.")), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className={styles.editor} aria-busy={busy}>
			<section className={styles.section} aria-labelledby="avatar-title">
				<h3 id="avatar-title" className={app.h3}>
					{t("Avatar")}
				</h3>
				<div className={styles.upload}>
					<span className={styles.current}>
						<PersonMark id={viewer.id} size={32} preview={look.avatar} />
					</span>
					<div>
						<input
							hidden
							type="file"
							ref={input}
							accept={formats.join(",")}
							onChange={event => {
								const file = event.target.files?.[0];
								event.target.value = "";
								if (file) void upload(file);
							}}
						/>
						<Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>
							<ImageUpIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Upload photo")}
						</Button>
						<p className={app.muted}>{t("JPG, PNG, or WebP up to 10\u00a0MB. It is cropped to a centered square.")}</p>
						{uploadError ? <FieldError role="alert">{uploadError}</FieldError> : null}
					</div>
				</div>
				<ToggleGroup
					aria-label={t("Ready-made portraits")}
					variant="outline"
					disabled={busy}
					value={look.avatar.startsWith("data:") ? [] : [look.avatar]}
					onValueChange={([avatar]) => {
						if (avatar) {
							setUploadError("");
							setDraft({...look, avatar});
						}
					}}
				>
					{Object.entries(portraits).map(([key, {label}]) => (
						<ToggleGroupItem key={key} value={key} title={label} aria-label={label} className={styles.portrait}>
							<PersonMark id={viewer.id} size={32} preview={key} />
						</ToggleGroupItem>
					))}
					<ToggleGroupItem value="auto" className={styles.portrait}>
						<PersonMark id={viewer.id} size={32} preview="auto" />
						{t("Original")}
					</ToggleGroupItem>
				</ToggleGroup>
			</section>
			<section className={styles.section} aria-labelledby="comments-title">
				<h3 id="comments-title" className={app.h3}>
					{t("Comments")}
				</h3>
				<ToggleGroup<Appearance["theme"]>
					aria-label={t("Comment background")}
					className={styles.themes}
					variant="outline"
					disabled={busy}
					value={[look.theme]}
					onValueChange={([theme]) => theme && setDraft({...look, theme})}
				>
					{(Object.keys(themes) as Appearance["theme"][]).map(theme => (
						<ToggleGroupItem key={theme} value={theme} className={`${styles.theme} ${surface[theme] ?? ""}`}>
							{themes[theme]}
							<Landscape theme={theme} />
						</ToggleGroupItem>
					))}
				</ToggleGroup>
				<label className={styles.motion}>
					<Checkbox
						checked={look.theme !== "plain" && look.animated}
						disabled={busy || look.theme === "plain"}
						onCheckedChange={animated => setDraft({...look, animated})}
					/>
					{t("Animate the background")}
				</label>
				<div className={issue.thread} role="group" aria-label={t("Sample comment")}>
					<CommentSurface look={look}>
						<div className={issue.commentHead}>
							<PersonMark id={viewer.id} preview={look.avatar} />
							<strong>{viewer.name}</strong>
							<span className={issue.muted}>{t("now")}</span>
						</div>
						<div className={markdown.markdown}>{t("The mockup is ready. Could you look at the new version?")}</div>
					</CommentSurface>
				</div>
			</section>
			<div className={styles.footer}>
				<p className={app.muted}>
					{t("The avatar and background change in every workspace, including earlier comments and replies.")}
				</p>
				<div className={styles.actions}>
					<Button disabled={!changed || busy} onClick={() => void save()}>
						{t("Save appearance")}
					</Button>
					{changed ? (
						<Button
							variant="ghost"
							disabled={busy}
							onClick={() => {
								setUploadError("");
								setDraft(null);
							}}
						>
							{t("Cancel")}
						</Button>
					) : null}
				</div>
			</div>
		</div>
	);
}
