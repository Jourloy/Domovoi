"use client";

import {RefreshCwIcon, Trash2Icon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Badge, type BadgeProps} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/ui/button";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Spinner} from "@jourloy/00/ui/spinner";
import {Switch} from "@jourloy/00/ui/switch";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type TelegramBot, type TelegramChannel, type TelegramSetup} from "@/lib/api";
import {count, formatDateTime} from "@/lib/format";
import {t} from "@/lib/language";
import {botStateNames, channelKindNames, channelStateNames} from "@/lib/posts";
import {Confirm} from "./confirm";
import {useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./posts.module.css";

/** Bots, channels and the projects whose posts go out without a check; read again with every change. */
export function useTelegram() {
	const {slug} = useWorkspace();
	const [setup, setSetup] = useState<TelegramSetup | null>(null);
	const [failed, setFailed] = useState(false);
	const reload = useCallback(async () => {
		try {
			setSetup(await api.telegramSetup(slug));
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, [slug]);
	useEffect(() => {
		void reload();
	}, [reload]);
	useIssuesChanged(reload);
	return {setup, reload, failed};
}

const tones: Record<TelegramBot["state"] | TelegramChannel["state"], BadgeProps["variant"]> = {
	checking: "secondary",
	ok: "success",
	invalid: "destructive",
	no_rights: "warning",
	left: "destructive",
	missing: "destructive",
};

/** How a channel is named in a list: its title, else what it was added by. */
export function channelName(channel: Pick<TelegramChannel, "title" | "username" | "handle">) {
	return channel.title || (channel.username ? "@" + channel.username : channel.handle);
}

const rightNames = {
	get post() { return t("post##verb"); },
	get edit() { return t("edit##verb"); },
	get delete() { return t("delete##verb"); },
	get pin() { return t("pin##verb"); },
};

function failed(cause: unknown, fallback: string) {
	toast.add({title: errorText(cause, fallback), type: "error"});
}

/** Settings → Telegram: the owner connects bots and arranges channels, the others see what there is. */
export function TelegramChannels() {
	const ws = useWorkspace();
	const {setup, reload, failed: loadFailed} = useTelegram();
	const [busy, setBusy] = useState(false);
	const run = async (work: () => Promise<unknown>, fallback: string, done?: string) => {
		setBusy(true);
		try {
			await work();
			await reload();
			if (done) toast.add({title: done});
			return true;
		} catch (cause) {
			failed(cause, fallback);
			return false;
		} finally {
			setBusy(false);
		}
	};

	if (!setup) {
		return loadFailed ? (
			<section className={app.form}>
				<h2 className={app.h2}>Telegram</h2>
				<p className={app.muted}>{t("Could not load the bots and channels.")}</p>
				<div>
					<Button variant="outline" onClick={() => void reload()}>
						{t("Try again")}
					</Button>
				</div>
			</section>
		) : (
			<p className={app.muted} role="status">
				<Spinner aria-hidden="true" />{" "}{t("Loading bots and channels")}
			</p>
		);
	}

	const owner = ws.isOwner;
	return (
		<div className={app.stack}>
			<section className={app.form} aria-labelledby="telegram-title">
				<h2 id="telegram-title" className={app.h2}>
					Telegram
				</h2>
				<p className={app.muted}>
					{t("The workspace bot publishes posts to the channels and groups where it is an admin. An agent writes the post in an issue, a person reviews and accepts it, and the post goes out right away or at the set time.")}
				</p>
				{owner ? null : <p className={app.muted}>{t("Only a workspace owner can connect bots and channels.")}</p>}
			</section>

			<section className={app.form} aria-labelledby="telegram-bots">
				<h3 id="telegram-bots" className={app.h3}>
					{t("Bots")}
				</h3>
				{!setup.configured ? (
					<p className={app.muted}>{t("The server has no key for encrypting tokens, so a bot cannot be connected.")}</p>
				) : owner ? (
					<NewBot busy={busy} onAdd={token => run(() => api.addTelegramBot(ws.slug, token), t("Could not connect the bot."), t("Bot connected, checking the token"))} />
				) : null}
				{setup.bots.length ? (
					<ul className={app.rows}>
						{setup.bots.map(bot => (
							<li key={bot.id} className={app.rowItem}>
								<span className={styles.entry}>
									<span className={app.rowName}>
										{bot.username ? (
											<a href={`https://t.me/${encodeURIComponent(bot.username)}`} target="_blank" rel="noopener noreferrer">
												@{bot.username}
											</a>
										) : (
											t("Unnamed bot")
										)}
										{bot.name ? <span className={app.muted}> · {bot.name}</span> : null}
									</span>
									<span className={styles.facts}>
										<Badge variant={tones[bot.state]}>{botStateNames[bot.state]}</Badge>
										<span>{t("Connected {dateTime}", {dateTime: formatDateTime(bot.createdAt)})}</span>
									</span>
									{bot.error ? <span className={styles.error}>{bot.error}</span> : null}
								</span>
								{owner ? (
									<span className={app.rowActions}>
										<Button
											variant="ghost"
											size="icon"
											disabled={busy}
											aria-label={t("Check bot {name}", {name: bot.username || ""}).trim()}
											title={t("Check")}
											onClick={() => void run(() => api.checkTelegramBot(ws.slug, bot.id), t("Could not check the bot."))}
										>
											<RefreshCwIcon aria-hidden="true" strokeWidth={1.5} />
										</Button>
										<Confirm
											trigger={
												<Button variant="ghost" size="icon" disabled={busy} aria-label={t("Disconnect bot {name}", {name: bot.username}).trim()} title={t("Disconnect")}>
													<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
												</Button>
											}
											title={bot.username ? t("Disconnect the bot @{name}?", {name: bot.username}) : t("Disconnect the bot?")}
											description={t("Its channels will be removed from the settings and from posts. Published messages will stay in Telegram.")}
											action={t("Disconnect")}
											onConfirm={() => void run(() => api.removeTelegramBot(ws.slug, bot.id), t("Could not disconnect the bot."), t("Bot disconnected"))}
										/>
									</span>
								) : null}
							</li>
						))}
					</ul>
				) : (
					<p className={app.muted}>{t("No bots yet.")}</p>
				)}
			</section>

			<section className={app.form} aria-labelledby="telegram-channels">
				<h3 id="telegram-channels" className={app.h3}>
					{t("Channels and groups")}
				</h3>
				<p className={app.muted}>
					{t("Make the bot an admin of a channel or group with the right to post messages, and the channel appears here on its own. If another program receives the bot's updates, add the channel by hand.")}
				</p>
				{owner && setup.bots.length ? (
					<NewChannel bots={setup.bots} busy={busy} onAdd={(botId, handle) => run(() => api.addTelegramChannel(ws.slug, botId, handle), t("Could not add the channel."), t("Channel added, checking the bot's rights"))} />
				) : null}
				{setup.channels.length ? (
					<ul className={app.rows}>
						{setup.channels.map(channel => (
							<Channel
								key={channel.id}
								channel={channel}
								bot={setup.bots.find(bot => bot.id === channel.botId)}
								busy={busy}
								owner={owner}
								run={run}
							/>
						))}
					</ul>
				) : (
					<p className={app.muted}>{t("No channels yet.")}</p>
				)}
			</section>

			<section className={app.form} aria-labelledby="telegram-autopublish">
				<h3 id="telegram-autopublish" className={app.h3}>
					{t("Publishing without review")}
				</h3>
				<p className={app.muted}>
					{t("Agents publish posts from the selected projects themselves, without review by a person. Posts of issues without a project always wait for review.")}
				</p>
				{ws.projects.length ? (
					<ul className={app.rows}>
						{ws.projects.map(project => {
							const on = setup.autopublish.includes(project.id);
							const id = `autopublish-${project.id}`;
							return (
								<li key={project.id} className={app.rowItem}>
									<label htmlFor={id} className={app.rowMain}>
										{project.name}
									</label>
									{owner ? (
										<Switch
											id={id}
											checked={on}
											disabled={busy}
											onCheckedChange={next =>
												void run(() => api.setAutopublish(ws.slug, project.id, next), t("Could not save the setting."))
											}
										/>
									) : (
										<span id={id} className={app.muted}>
											{on ? t("Without review") : t("With review")}
										</span>
									)}
								</li>
							);
						})}
					</ul>
				) : (
					<p className={app.muted}>{t("No projects yet.")}</p>
				)}
			</section>
		</div>
	);
}

function NewBot({busy, onAdd}: {busy: boolean; onAdd: (token: string) => Promise<boolean>}) {
	const id = useId();
	const [token, setToken] = useState("");
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (token.trim() && (await onAdd(token.trim()))) setToken("");
	};
	return (
		<form className={app.form} onSubmit={submit}>
			<div className={app.inline}>
				<Field>
					<FieldLabel htmlFor={id}>{t("Bot token")}</FieldLabel>
					<Input
						id={id}
						type="password"
						autoComplete="off"
						spellCheck={false}
						value={token}
						placeholder={t("123456789:AA…")}
						onChange={event => setToken(event.target.value)}
					/>
				</Field>
				<Button type="submit" disabled={busy || !token.trim()} aria-busy={busy || undefined}>
					{t("Connect bot")}
				</Button>
			</div>
			<p className={app.muted}>
				{t("Get the token from @BotFather. Domovoi stores it encrypted and never shows it. A bot can be connected to only one workspace.")}
			</p>
		</form>
	);
}

function NewChannel({
	bots,
	busy,
	onAdd,
}: {
	bots: TelegramBot[];
	busy: boolean;
	onAdd: (botId: string, handle: string) => Promise<boolean>;
}) {
	const id = useId();
	const [botId, setBotId] = useState(bots[0].id);
	const [handle, setHandle] = useState("");
	const chosen = bots.some(bot => bot.id === botId) ? botId : bots[0].id;
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (handle.trim() && (await onAdd(chosen, handle.trim()))) setHandle("");
	};
	return (
		<form className={app.inline} onSubmit={submit}>
			<Field>
				<FieldLabel htmlFor={`${id}-handle`}>{t("Channel or group")}</FieldLabel>
				<Input
					id={`${id}-handle`}
					value={handle}
					maxLength={255}
					placeholder={t("@channel, t.me/channel or chat ID")}
					onChange={event => setHandle(event.target.value)}
				/>
			</Field>
			{bots.length > 1 ? (
				<Field>
					<FieldLabel htmlFor={`${id}-bot`}>{t("Bot")}</FieldLabel>
					<NativeSelect id={`${id}-bot`} value={chosen} onChange={event => setBotId(event.target.value)}>
						{bots.map(bot => (
							<NativeSelectOption key={bot.id} value={bot.id}>
								{bot.username ? "@" + bot.username : t("Unnamed bot")}
							</NativeSelectOption>
						))}
					</NativeSelect>
				</Field>
			) : null}
			<Button type="submit" variant="outline" disabled={busy || !handle.trim()}>
				{t("Add channel")}
			</Button>
		</form>
	);
}

function Channel({
	channel,
	bot,
	busy,
	owner,
	run,
}: {
	channel: TelegramChannel;
	bot: TelegramBot | undefined;
	busy: boolean;
	owner: boolean;
	run: (work: () => Promise<unknown>, fallback: string, done?: string) => Promise<boolean>;
}) {
	const ws = useWorkspace();
	const name = channelName(channel);
	const rights = Object.entries(rightNames);
	const granted = rights.filter(([key]) => channel.rights[key as keyof typeof rightNames]).map(([, text]) => text);
	const missing = rights.filter(([key]) => !channel.rights[key as keyof typeof rightNames]).map(([, text]) => text);
	const project = ws.projects.find(item => item.id === channel.projectId);
	return (
		<li className={app.rowItem}>
			<span className={styles.entry}>
				<span className={app.rowName}>
					{channel.username ? (
						<a href={`https://t.me/${encodeURIComponent(channel.username)}`} target="_blank" rel="noopener noreferrer">
							{name}
						</a>
					) : (
						name
					)}
					<span className={app.muted}>
						{" "}
						· {channelKindNames[channel.kind]}
						{channel.username ? ` · @${channel.username}` : channel.chatId ? t(" · private") : ""}
					</span>
				</span>
				<span className={styles.facts}>
					<Badge variant={tones[channel.state]}>{channelStateNames[channel.state]}</Badge>
					{bot?.username ? <span>{t("Bot @{username}", {username: bot.username})}</span> : null}
					{channel.checkedAt ? <span>{t("Checked {dateTime}", {dateTime: formatDateTime(channel.checkedAt)})}</span> : null}
					{channel.members !== null ? <span>{count(channel.members, ["subscriber", "subscribers"])}</span> : null}
				</span>
				{channel.state !== "checking" ? (
					<span className={app.muted}>
						{granted.length ? t("Can {granted}.", {granted: granted.join(", ")}) : t("No rights.")}
						{granted.length && missing.length ? t(" Cannot {missing}.", {missing: missing.join(", ")}) : ""}
					</span>
				) : null}
				{channel.error ? <span className={styles.error}>{channel.error}</span> : null}
				{channel.discussion === "missing" ? (
					<span className={app.muted}>
						{t("The channel has a discussion group. To see comments under posts, make the bot an admin of that group.")}
					</span>
				) : null}
			</span>
			<span className={app.rowActions}>
				{owner ? (
					<>
						<NativeSelect
							aria-label={t("Project of channel {name}", {name})}
							value={channel.projectId ?? ""}
							disabled={busy}
							onChange={event =>
								void run(
									() => api.moveTelegramChannel(ws.slug, channel.id, event.target.value || null),
									t("Could not change the channel project.")
								)
							}
						>
							<NativeSelectOption value="">{t("No project")}</NativeSelectOption>
							{ws.projects.map(item => (
								<NativeSelectOption key={item.id} value={item.id}>
									{item.name}
								</NativeSelectOption>
							))}
						</NativeSelect>
						<Button
							variant="ghost"
							size="icon"
							disabled={busy}
							aria-label={t("Check channel {name}", {name})}
							title={t("Check")}
							onClick={() => void run(() => api.checkTelegramChannel(ws.slug, channel.id), t("Could not check the channel."))}
						>
							<RefreshCwIcon aria-hidden="true" strokeWidth={1.5} />
						</Button>
						<Confirm
							trigger={
								<Button variant="ghost" size="icon" disabled={busy} aria-label={t("Delete channel {name}", {name})} title={t("Delete")}>
									<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
								</Button>
							}
							title={t("Delete channel “{name}”?", {name})}
							description={t("The channel will be removed from posts. Messages in Telegram will stay.")}
							action={t("Delete")}
							onConfirm={() => void run(() => api.removeTelegramChannel(ws.slug, channel.id), t("Could not delete the channel."), t("Channel deleted"))}
						/>
					</>
				) : (
					<span className={app.muted}>{project ? project.name : t("No project")}</span>
				)}
			</span>
		</li>
	);
}
