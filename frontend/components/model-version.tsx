"use client";

import {ArrowUpRightIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, DownloadIcon, PlayIcon} from "lucide-react";
import {useRef, useState} from "react";
import {Button} from "@/components/cast/button";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {DropdownMenu, DropdownMenuContent, DropdownMenuLinkItem, DropdownMenuTrigger} from "@/components/cast/dropdown-menu";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/cast/select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import type {ModelVersion} from "@/lib/api";
import {ago, fileSize, formatDateTime} from "@/lib/format";
import {t} from "@/lib/language";
import {versionContents} from "@/lib/models";
import {useAttachments} from "./attachments";
import {UserAvatar} from "./icons";
import {Markdown} from "./markdown";
import styles from "./model.module.css";

export function Versions({
	isSet,
	active,
	versions,
	shown,
	onSelect,
}: {
	isSet: boolean;
	active: boolean;
	versions: ModelVersion[];
	shown: ModelVersion;
	onSelect: (id: string) => void;
}) {
	const attachments = useAttachments();
	const {media, files, text} = versionContents(shown.body, attachments ?? []);
	const nameOf = (version: ModelVersion) => (version.ofSet ? t("Set style") : t("Version {number}", {number: version.number}));
	const items = versions.map(version => ({value: version.id, label: nameOf(version)}));

	return (
		<div className={styles.version}>
			<div className={styles.toolbar}>
				{items.length > 1 ? (
					<Select items={items} value={shown.id} onValueChange={id => id && onSelect(id)}>
						<SelectTrigger size="sm" aria-label={t("Version")} className={styles.picker}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent align="start" alignItemWithTrigger={false}>
							{items.map(({value, label}, index) => (
								<SelectItem key={value} value={value}>
									{label}
									{index === 0 ? t(" · latest") : ""}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				) : (
					<strong>{nameOf(shown)}</strong>
				)}
				<span className={styles.byline}>
					<UserAvatar user={shown.author} size="sm" />
					{shown.author.name || t("Member")}
					<time dateTime={shown.createdAt} title={formatDateTime(shown.createdAt)}>
						{ago(shown.createdAt)}
					</time>
				</span>
				{files.length ? (
					<DropdownMenu>
						<DropdownMenuTrigger render={<Button size="sm" variant="ghost" />} className={styles.download}>
							<DownloadIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Download")}
							<ChevronDownIcon aria-hidden="true" strokeWidth={1.5} />
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							{files.map(file => (
								<DropdownMenuLinkItem key={file.id} href={file.downloadUrl!} closeOnClick>
									{file.fileName} · {fileSize(file.size)}
								</DropdownMenuLinkItem>
							))}
						</DropdownMenuContent>
					</DropdownMenu>
				) : null}
			</div>
			{!attachments ? (
				<Skeleton className={styles.preview} aria-label={t("Loading version files")} />
			) : media.length ? (
				<>
					<Gallery key={shown.id} media={media} active={active} />
					{text ? (
						<Collapsible key={`text-${shown.id}`} defaultOpen={shown.stage !== "modeling" && shown.stage !== "animating"}>
							<CollapsibleTrigger className={styles.disclosure}>
								<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
								{shown.stage === "finding" ? t("Model file") :
									shown.stage === "motion_references" ? t("Motion by frame") :
									shown.stage === "references" ? (isSet || shown.ofSet ? t("Set style") : t("Model sheet")) : t("Version description")}
							</CollapsibleTrigger>
							<CollapsibleContent>
								<Markdown text={text} />
							</CollapsibleContent>
						</Collapsible>
					) : null}
				</>
			) : (
				<Markdown text={shown.body} />
			)}
		</div>
	);
}

function Gallery({media, active}: {media: ReturnType<typeof versionContents>["media"]; active: boolean}) {
	const [index, setIndex] = useState(0);
	const thumbs = useRef<HTMLDivElement>(null);
	// Remember the angle when comparing with references, without playing a video in the hidden tab.
	if (!active) return null;
	const current = media[index] ?? media[0];
	const move = (delta: number) => {
		const next = (index + delta + media.length) % media.length;
		setIndex(next);
		const row = thumbs.current;
		const button = row?.children[next];
		if (row && button instanceof HTMLElement) {
			row.scrollLeft = button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2;
		}
	};
	return (
		<figure className={styles.gallery} aria-label={t("Version preview")}>
			<div className={styles.preview}>
				{current.video ? (
					<video
						key={current.id}
						controls
						playsInline
						preload="metadata"
						src={current.url}
						aria-label={current.caption}
					/>
				) : (
					<a href={current.url} target="_blank" rel="noopener noreferrer">
						{/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
						<img src={current.url} alt={current.caption} />
					</a>
				)}
			</div>
			<figcaption className={styles.caption}>
				{media.length > 1 ? (
					<>
						<Button variant="ghost" size="icon-sm" aria-label={t("Previous frame")} onClick={() => move(-1)}>
							<ChevronLeftIcon aria-hidden="true" strokeWidth={1.5} />
						</Button>
						<span>
							{index + 1} / {media.length}
						</span>
						<Button variant="ghost" size="icon-sm" aria-label={t("Next frame")} onClick={() => move(1)}>
							<ChevronRightIcon aria-hidden="true" strokeWidth={1.5} />
						</Button>
					</>
				) : null}
				<span className={styles.captionText} aria-live="polite">
					{current.caption}
				</span>
				<Button
					variant="ghost"
					size="icon-sm"
					nativeButton={false}
					aria-label={t("Open the original in a new tab")}
					render={<a href={current.url} target="_blank" rel="noopener noreferrer" />}
				>
					<ArrowUpRightIcon aria-hidden="true" strokeWidth={1.5} />
				</Button>
			</figcaption>
			{media.length > 1 ? (
				<div ref={thumbs} className={styles.thumbs} role="group" aria-label={t("Images and videos")}>
					{media.map((item, place) => (
						<button
							key={item.id}
							type="button"
							aria-label={item.caption}
							title={item.caption}
							aria-pressed={item === current}
							onClick={() => setIndex(place)}
						>
							{item.video ? (
								<>
									<PlayIcon aria-hidden="true" size={16} strokeWidth={1.5} />
									<span>{item.caption}</span>
								</>
							) : (
								// eslint-disable-next-line @next/next/no-img-element -- signed storage URL
								<img loading="lazy" src={item.url} alt="" />
							)}
						</button>
					))}
				</div>
			) : null}
		</figure>
	);
}
