"use client";

import {ChevronDownIcon, ChevronUpIcon} from "lucide-react";
import {useEffect, useState, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/cast/table";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type Analytics, type StatSource, type YoutubeChannel} from "@/lib/api";
import {
	additions,
	byLanguage,
	comparison,
	firstDaysOf,
	groupTraffic,
	languageName,
	releases,
	steamLanguage,
	steamLink,
	type Group,
	type Release,
} from "@/lib/analytics";
import {formatDateTime, formatDay} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {platformNames} from "@/lib/videos";
import {useIssuesChanged} from "./create-issue";
import {format, isOld, signed, VideoPerformance} from "./video-performance";
import {useWorkspace} from "./workspace";
import {channelLabel} from "./youtube-channels";
import app from "./app.module.css";
import styles from "./video-analytics.module.css";

const trafficNames = () => [t("Visits"), t("Tracked"), t("Wishlists"), t("Purchases")];

export function VideoAnalytics({projectId, identifier, identifiers}: {projectId: string; identifier?: string; identifiers?: Set<string>}) {
	const ws = useWorkspace();
	const [data, setData] = useState<Analytics | null>(null);
	const [sources, setSources] = useState<StatSource[]>([]);
	const [channels, setChannels] = useState<YoutubeChannel[]>([]);
	const [error, setError] = useState("");
	const [revision, setRevision] = useState(0);
	const [utm, setUtm] = useState(false);
	const [language, setLanguage] = useState("");
	const [focus, setFocus] = useState("");
	/** A language chosen in the table of one video: the list keeps its own filter. */
	const [picked, setPicked] = useState({identifier: "", language: ""});
	const [days, setDays] = useState(7);
	const refresh = () => setRevision(value => value + 1);
	useIssuesChanged(refresh);
	useEffect(() => {
		let active = true;
		void Promise.all([
			api.videoAnalytics(ws.slug, projectId),
			api.projectStats(ws.slug, projectId),
			api.youtubeChannels(ws.slug),
		])
			.then(([result, stats, connections]) => {
				if (!active) return;
				setData(result);
				setSources(stats.sources);
				setChannels(connections.channels);
				setError("");
			})
			.catch(cause => {
				if (active) setError(errorText(cause, t("Could not load the statistics.")));
			});
		return () => {
			active = false;
		};
	}, [projectId, ws.slug, revision]);
	if (error)
		return (
			<div role="alert">
				{error}{" "}
				<Button variant="outline" onClick={refresh}>
					{t("Try again")}
				</Button>
			</div>
		);
	if (!data)
		return (
			<p className={app.muted} role="status">
				{t("Loading statistics…")}
			</p>
		);
	const posts = identifiers ? data.posts.filter(post => identifiers.has(post.identifier)) : data.posts;
	const all = releases(posts, "");
	const own = identifier ? all.filter(item => item.identifier === identifier) : all;
	const languages = [
		...new Set(own.flatMap(item => byLanguage(item.posts).flatMap(group => group.language || []))),
	];
	const shownLanguage = languages.includes(language) ? language : "";
	const shown = identifier ? own : releases(posts, shownLanguage);
	const index = Math.max(
		0,
		shown.findIndex(item => item.identifier === focus)
	);
	// The list may hold one language of a video, its page always holds all of them.
	const selected = own.find(item => item.identifier === shown[index]?.identifier);
	const steam = sources.find(item => item.platform === "steam");
	const report = utm && steam && !identifier;
	const filters = (
		<>
			{!identifier && languages.length > 1 ? (
				<NativeSelect
					aria-label={t("Language")}
					value={shownLanguage}
					onChange={event => setLanguage(event.target.value)}
				>
					<NativeSelectOption value="">{t("All languages")}</NativeSelectOption>
					{languages.map(key => (
						<NativeSelectOption key={key} value={key}>
							{languageName(key)}
						</NativeSelectOption>
					))}
				</NativeSelect>
			) : null}
			<NativeSelect
				aria-label={t("Period")}
				value={days}
				onChange={event => setDays(Number(event.target.value))}
			>
				{[3, 7, 30].map(n => (
					<NativeSelectOption key={n} value={n}>
						{t("First {n} day|First {n} days", {n})}
					</NativeSelectOption>
				))}
			</NativeSelect>
		</>
	);
	const performance = selected ? (
		<VideoPerformance
			projectId={projectId}
			release={selected}
			all={all}
			sources={sources}
			channels={channels}
			utm={data.utm}
			days={days}
			language={picked.identifier === selected.identifier ? picked.language : shownLanguage}
			revision={revision}
			onLanguage={next => setPicked({identifier: selected.identifier, language: next})}
			onSelect={
				identifier
					? undefined
					: next => {
							if (!shown.some(item => item.identifier === next)) setLanguage("");
							setFocus(next);
						}
			}
		/>
	) : null;
	if (identifier)
		return (
			<section className={styles.stack} aria-label={t("Video analytics")}>
				<div className={styles.controls}>{filters}</div>
				{performance}
			</section>
		);
	return (
		<section className={styles.stack} aria-label={t("Analytics of videos")}>
			<div className={styles.controls}>
				{steam ? (
					<>
						<Button
							variant={!report ? "default" : "outline"}
							aria-pressed={!report}
							onClick={() => setUtm(false)}
						>
							{t("Results")}
						</Button>
						<Button
							variant={report ? "default" : "outline"}
							aria-pressed={Boolean(report)}
							onClick={() => setUtm(true)}
						>
							{t("Steam links")}
						</Button>
					</>
				) : null}
				{!report && all.length ? filters : null}
			</div>
			{report ? (
				<SteamReport
					projectId={projectId}
					steam={steam}
					report={data.utm}
					channels={channels}
					refresh={refresh}
				/>
			) : !selected ? (
				<p className={app.muted}>
					{identifiers ? t("No publications in this format yet.") : t("Statistics will appear here after videos are released.")}
				</p>
			) : (
				<div className={styles.columns}>
					<ReleaseList
						releases={shown}
						selected={selected.identifier}
						language={shownLanguage}
						days={days}
						steam={steam}
						onSelect={setFocus}
					/>
					<article className={styles.detail} aria-labelledby="release-title">
						<header className={styles.head}>
							<div>
								<h2 id="release-title" className={app.h2}>
									{selected.name}
								</h2>
								<p className={app.muted}>
									{t("Released {day} ·", {day: formatDay(selected.day)})}{" "}
									<Link href={`/w/${ws.slug}/video/${selected.identifier}`}>
										{selected.identifier}
									</Link>
								</p>
							</div>
							<div className={styles.turn}>
								<Button
									variant="outline"
									size="icon"
									aria-label={t("Newer video")}
									title={t("Newer video")}
									disabled={index === 0}
									onClick={() => setFocus(shown[index - 1].identifier)}
								>
									<ChevronUpIcon aria-hidden="true" strokeWidth={1.5} />
								</Button>
								<Button
									variant="outline"
									size="icon"
									aria-label={t("Older video")}
									title={t("Older video")}
									disabled={index === shown.length - 1}
									onClick={() => setFocus(shown[index + 1].identifier)}
								>
									<ChevronDownIcon aria-hidden="true" strokeWidth={1.5} />
								</Button>
							</div>
						</header>
						{performance}
					</article>
				</div>
			)}
		</section>
	);
}

/** Videos by day of release: the bar compares their views, the number under it tells what changed on Steam. */
function ReleaseList({
	releases: list,
	selected,
	language,
	days,
	steam,
	onSelect,
}: {
	releases: Release[];
	selected: string;
	language: string;
	days: number;
	steam: StatSource | undefined;
	onSelect: (identifier: string) => void;
}) {
	const items = list.map(release => {
		const points =
			steam && !isOld(release.day)
				? additions(steam, steamLanguage(steam, release, language))
				: [];
		return {
			...release,
			views: firstDaysOf(release.posts, days),
			change: comparison(points, release.day, days, "sum"),
		};
	});
	const most = Math.max(1, ...items.map(item => item.views?.totals[0] ?? 0));
	const dates = [...new Set(items.map(item => item.day))];
	return (
		<nav className={styles.list} aria-label={t("Videos by release date")}>
			{dates.map(day => (
				<section key={day} aria-labelledby={"release-" + day}>
					<h3 id={"release-" + day} className={styles.day}>
						{formatDay(day)}
					</h3>
					<ul>
						{items
							.filter(item => item.day === day)
							.map(item => {
								const views = item.views?.totals[0];
								return (
									<li key={item.identifier}>
										<button
											type="button"
											className={styles.release}
											aria-current={
												item.identifier === selected ? "true" : undefined
											}
											onClick={() => onSelect(item.identifier)}
										>
											<span className={styles.releaseName}>{item.name}</span>
											<span className={styles.releaseLanguages}>
												{byLanguage(item.posts)
													.map(group => group.name)
													.join(", ")}
											</span>
											{views === undefined ? null : (
												<span className={styles.track} aria-hidden="true">
													<span style={{width: (views / most) * 100 + "%"}} />
												</span>
											)}
											<span className={styles.releaseNumbers}>
												<span>
													{views === undefined
														? t("No views")
														: t("Views: {format}", {format: format(views)})}
													{item.views && item.views.known < days
														? t(" · in {n} day| · in {n} days", {n: item.views.known})
														: ""}
												</span>
												{item.change.length ? (
													<span>
														{t("Wishlists: {signed}", {signed: signed(
															item.change.after! - item.change.before!
														)})}
													</span>
												) : null}
											</span>
										</button>
									</li>
								);
							})}
					</ul>
				</section>
			))}
		</nav>
	);
}

function SteamReport({
	projectId,
	steam,
	report,
	channels,
	refresh,
}: {
	projectId: string;
	steam: StatSource;
	report: Analytics["utm"];
	channels: YoutubeChannel[];
	refresh: () => void;
}) {
	const ws = useWorkspace();
	const [group, setGroup] = useState<Group>("platform");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const file = data.get("csv");
		if (!(file instanceof File)) return;
		setBusy(true);
		setError("");
		try {
			const {matched} = await api.importUtm(ws.slug, projectId, {
				csv: await file.text(),
				start: String(data.get("start")),
				end: String(data.get("end")),
			});
			toast.add({title: t("Links in the report: {matched}", {matched})});
			refresh();
		} catch (cause) {
			setError(errorText(cause, t("Could not read the report.")));
		} finally {
			setBusy(false);
		}
	};
	const traffic = groupTraffic(report?.rows ?? [], group);
	const profiles = [
		...channels.map(c => ({
			name: t("YouTube · {channelLabel}", {channelLabel: channelLabel(c)}),
			platform: "youtube" as const,
			id: c.id,
		})),
		...(["tiktok", "instagram"] as const).map(platform => ({
			name: platformNames[platform],
			platform,
			id: projectId,
		})),
	];
	const [profile, setProfile] = useState("");
	const target = profiles.find(p => p.id + p.platform === profile) ?? profiles[0];
	const link = steamLink(steam.url, target.platform, target.id, true);
	return (
		<div className={styles.stack}>
			{report ? (
				<>
					<div className={styles.controls}>
						<h2 className={app.h2}>
							{formatDay(report.start)} — {formatDay(report.end)}
						</h2>
						<NativeSelect
							aria-label={t("Compare sources")}
							value={group}
							onChange={event => setGroup(event.target.value as Group)}
						>
							<NativeSelectOption value="platform">{t("By platform")}</NativeSelectOption>
							<NativeSelectOption value="channel">{t("By channel")}</NativeSelectOption>
							<NativeSelectOption value="post">{t("By publication")}</NativeSelectOption>
						</NativeSelect>
					</div>
					<div className={styles.table}>
						<Table aria-label={t("Visits from Steam links")}>
							<TableHeader>
								<TableRow>
									<TableHead>{t("Source")}</TableHead>
									{trafficNames().map(name => (
										<TableHead numeric key={name}>
											{name}
										</TableHead>
									))}
								</TableRow>
							</TableHeader>
							<TableBody>
								{traffic.map((item, i) => (
									<TableRow key={i}>
										<TableCell>{item.name}</TableCell>
										{[item.visits, item.tracked, item.wishlists, item.purchases].map(
											(n, j) => (
												<TableCell numeric key={j} data-label={trafficNames()[j]}>
													{format(n)}
												</TableCell>
											)
										)}
									</TableRow>
								))}
							</TableBody>
						</Table>
					</div>
					<p className={app.muted}>
						{t("Steam UTM Analytics · uploaded {dateTime}. Steam counts actions within 72 hours of a tracked visit. Profile links count only toward the totals of channels and platforms.", {dateTime: formatDateTime(report.importedAt)})}
					</p>
				</>
			) : null}
			{ws.isOwner ? (
				<form className={styles.stack} onSubmit={submit}>
					<h2 className={app.h2}>{t("Import from Steamworks")}</h2>
					<p className={app.muted}>
						{rich("Download the CSV broken down by tags from <a>UTM Analytics</a>. Enter the dates of the export. A new report replaces the previous one. The table includes only Domovoi links for this game.", {a: text => <a
							href="https://partner.steamgames.com/doc/marketing/utm_analytics"
							target="_blank"
							rel="noreferrer"
						>{text}</a>})}
					</p>
					<div className={styles.controls}>
						<Field>
							<FieldLabel htmlFor="utm-from">{t("From")}</FieldLabel>
							<Input id="utm-from" name="start" type="date" required />
						</Field>
						<Field>
							<FieldLabel htmlFor="utm-to">{t("To")}</FieldLabel>
							<Input id="utm-to" name="end" type="date" required />
						</Field>
						<Field>
							<FieldLabel htmlFor="utm-file">{t("Steam report")}</FieldLabel>
							<Input
								id="utm-file"
								name="csv"
								type="file"
								accept=".csv,text/csv"
								required
							/>
						</Field>
						<Button type="submit" disabled={busy}>
							{t("Import")}
						</Button>
					</div>
					{error ? <p role="alert">{error}</p> : null}
				</form>
			) : null}
			<h2 className={app.h2}>{t("Profile link")}</h2>
			<div className={styles.controls}>
				<NativeSelect
					aria-label={t("Profile")}
					value={target.id + target.platform}
					onChange={event => setProfile(event.target.value)}
				>
					{profiles.map(p => (
						<NativeSelectOption key={p.id + p.platform} value={p.id + p.platform}>
							{p.name}
						</NativeSelectOption>
					))}
				</NativeSelect>
				<Button
					variant="outline"
					onClick={() =>
						void navigator.clipboard
							.writeText(link)
							.then(() => toast.add({title: t("Link copied")}))
							.catch(() =>
								toast.add({type: "error", title: t("Copy the link from the field manually.")})
							)
					}
				>
					{t("Copy link")}
				</Button>
			</div>
			<Input
				aria-label={t("Link to the game page")}
				readOnly
				value={link}
				onFocus={event => event.target.select()}
			/>
			<p className={app.muted}>
				{t("Put this link in the profile. For a particular video, copy the link from its page.")}
			</p>
		</div>
	);
}
