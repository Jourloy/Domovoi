"use client";

import {useCallback, useEffect, useId, useRef, useState, type FormEvent} from "react";
import {CheckIcon} from "lucide-react";
import {Button} from "@jourloy/00/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {sheet} from "@jourloy/00/cast/figures";
import {
	api,
	errorText,
	type AgentService,
	type LoginService,
	type ServiceList,
	type ServiceName,
	type ServiceRun,
} from "@/lib/api";
import {count} from "@/lib/format";
import {locale, rich, t} from "@/lib/language";
import {available, limitProblem, modelShortfall, setupStep, tellsBalance} from "@/lib/service-setup";
import {Confirm} from "./confirm";
import {Panel} from "./settings-panel";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./automation.module.css";
import own from "./settings.module.css";
import setup from "./agent-services.module.css";

const services = [
	{
		service: "elevenlabs",
		get name() { return t("ElevenLabs"); },
		get about() { return t("Voice lines up to 500 characters and sound effects up to 10 seconds."); },
	},
	{
		service: "gemini",
		get name() { return t("Gemini"); },
		get about() { return t("References and textures in 1K, dialogue and translations. Up to 2,000 characters per request."); },
	},
	{
		service: "tripo",
		name: "Tripo Studio · MCP",
		get about() { return t("Models from text and images, segmentation, mesh simplification, UV, textures, PBR, rigs, and motion."); },
	},
	{
		service: "meshy",
		name: "Meshy · MCP",
		get about() { return t("Models from text and images, remeshing, textures, rigs, library animations, and motion from text."); },
	},
	{
		service: "scenario",
		name: "Scenario",
		get about() { return t("Training a model on references prepared in Scenario and generating images in the style of the game."); },
	},
] as const;

const units = {
	get elevenlabs() { return t("credits"); },
	get gemini() { return t("US¢"); },
	get tripo() { return t("credits"); },
	get meshy() { return t("credits"); },
	scenario: "CU",
};

const pricing = {
	get elevenlabs() { return t("Effects cost 40 credits per second. Voice lines are counted at one credit per character. See ElevenLabs for voice surcharges."); },
	get gemini() { return t("Each text request reserves 1 US cent, each image 10 cents. The final price depends on the number of tokens."); },
	get tripo() { return t("The estimate for Studio is approximate. Creating a model reserves 200 credits, options included. See Studio for the exact price."); },
	get meshy() { return t("The price with the most expensive options is reserved: 50 credits for a model from an image, 35 from text. The Meshy balance must cover the whole remaining budget."); },
	get scenario() { return t("Before each run, Domovoi asks Scenario for the price in compute units and rounds it up."); },
};

const fieldNames = {
	get limit() { return t("Run limit"); },
	get budget() { return t("Total budget"); },
	get perProject() { return t("Per project"); },
	get perIssue() { return t("Per issue"); },
	get perCall() { return t("Per operation"); },
};
const fields = Object.keys(fieldNames) as (keyof typeof fieldNames)[];

const stepNames = () => [t("Connection"), t("Limits"), t("Agents"), t("Check")];
const actionNames = () => [t("Connect"), t("Set limits"), t("Choose agents"), t("Check access")];

const verified = {
	get elevenlabs() { return t("The key works. ElevenLabs returned the subscription details. Make sure the key allows speech and sound effects."); },
	get gemini() { return t("The key works. The Gemini text model supports generation."); },
	get tripo() { return t("Tripo Studio offers the MCP tools for creating models. Check the balance in Studio before a run."); },
	get meshy() { return t("Meshy offers the MCP tools for creating models, and the balance is enough to work with."); },
	get scenario() { return t("Scenario accepted the key and the secret. The cost depends on the model and the request."); },
};

type Check = {ok: boolean; message: string};

function CheckResult({result}: {result: Check}) {
	return (
		<div className={setup.result} data-ok={result.ok} role="status">
			<strong>{result.ok ? t("The service is ready") : t("Check failed")}</strong>
			<p>{result.message}</p>
		</div>
	);
}

const operations: Record<string, string> = {
	get elevenlabs_speech() { return t("Voice line"); },
	get elevenlabs_sound() { return t("Sound effect"); },
	get gemini_text() { return t("Text"); },
	get gemini_image() { return t("Image"); },
	get meshy_text_to_3d_preview() { return t("Model from text"); },
	get meshy_text_to_3d_refine() { return t("Texture for a model from text"); },
	get meshy_image_to_3d() { return t("Model from an image"); },
	get meshy_multi_image_to_3d() { return t("Model from several images"); },
	get meshy_texture_model() { return t("Texture"); },
	get meshy_remesh_model() { return t("Remesh"); },
	get meshy_check_rigging() { return t("Rig check"); },
	get meshy_rig_model() { return t("Rig"); },
	get meshy_animate_model() { return t("Animation"); },
	get meshy_text_to_motion() { return t("Motion from text"); },
	get meshy_text_to_image() { return t("Image"); },
	get meshy_image_to_image() { return t("Image from an image"); },
	get meshy_image_to_relief() { return t("Relief"); },
	get meshy_resize_model() { return t("Model size"); },
	get meshy_download_model() { return t("Model download"); },
	get scenario_train() { return t("Model training"); },
	get scenario_generate() { return t("Image"); },
	get tripo_text_to_model() { return t("Model from text"); },
	get tripo_image_to_model() { return t("Model from an image"); },
	get tripo_multiview_to_model() { return t("Model from several views"); },
	get tripo_texture_model() { return t("Texture"); },
	get tripo_rig_model() { return t("Rig"); },
	get tripo_text_to_motion() { return t("Motion from text"); },
	get tripo_retarget_model() { return t("Motion retargeting"); },
	get tripo_smart_low_poly_model() { return t("Mesh simplification"); },
	get tripo_generate_pbr() { return t("PBR materials"); },
	get tripo_uv_unwrap() { return t("UV unwrap"); },
	get tripo_segment_model() { return t("Model segmentation"); },
	get tripo_texture_upscale() { return t("Texture upscale"); },
	get tripo_complete_model() { return t("Part completion"); },
	get tripo_create_image_upload_grant() { return t("Reference upload"); },
	get tripo_export_model() { return t("Model export"); },
};

const logins: Record<LoginService, string> = {get tripo() { return t("Tripo"); }, get meshy() { return t("Meshy"); }};

function isLogin(service: ServiceName): service is LoginService {
	return Object.hasOwn(logins, service);
}

function History({runs}: {runs: ServiceRun[]}) {
	const {member} = useWorkspace();
	return (
		<ul className={app.rows}>
			{runs.map(run => (
				<li key={run.id} className={app.rowItem}>
					<strong>
						{run.issue} · {run.cost} {units[run.service]}
					</strong>
					<span>
						{member(run.agentId)?.name ?? t("Agent")} · {run.project ?? t("No project")}
					</span>
					<span title={run.operation}>
						{services.find(item => item.service === run.service)?.name} ·{" "}
						{operations[run.operation] ?? run.operation}
					</span>
					<span className={app.muted}>
						{new Date(run.createdAt).toLocaleString(locale())}
					</span>
				</li>
			))}
		</ul>
	);
}

export function AgentServices() {
	const {slug, member, members} = useWorkspace();
	const agentIds = members.filter(m => m.kind === "app").map(m => m.id);
	const [data, setData] = useState<ServiceList | null>(null);
	const [editing, setEditing] = useState<ServiceName | null>(null);
	const [invite, setInvite] = useState<{service: LoginService; url: string} | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [checking, setChecking] = useState<ServiceName | null>(null);
	const [results, setResults] = useState<Partial<Record<ServiceName, Check>>>({});
	/** Credits left, or why they could not be read. */
	const [balances, setBalances] = useState<Partial<Record<ServiceName, number | string>>>({});
	const readBalance = useCallback(async (service: ServiceName) => {
		setBalances(current => ({...current, [service]: undefined}));
		let left: number | string;
		try {
			left = (await api.serviceBalance(slug, service)).balance ?? "";
		} catch (cause) {
			left = errorText(cause, t("Could not read the balance."));
		}
		setBalances(current => ({...current, [service]: left}));
	}, [slug]);
	const load = useCallback(async (invited?: LoginService) => {
		setBusy(true);
		setResults({});
		try {
			const result = await api.services(slug);
			setData(result);
			for (const {service} of result.services) if (tellsBalance(service)) void readBalance(service);
			const url = new URL(window.location.href);
			for (const service of Object.keys(logins) as LoginService[]) {
				if (!result.services.some(item => item.service === service)) continue;
				setInvite(current => (current?.service === service ? null : current));
				if (result.configured && (invited === service || url.searchParams.get("setup") === service)) {
					setEditing(service);
					url.searchParams.delete("setup");
					window.history.replaceState(window.history.state, "", url);
				}
			}
			setError("");
		} catch (cause) {
			setError(errorText(cause, t("Could not load the service settings.")));
		} finally {
			setBusy(false);
		}
	}, [slug, readBalance]);
	useEffect(() => {
		setInvite(null);
		void load();
	}, [load]);

	const check = async (service: ServiceName) => {
		setBusy(true);
		setChecking(service);
		let result: Check;
		try {
			const latest = await api.services(slug);
			setData(latest);
			setResults(current => {
				const unchanged = {...current};
				for (const previous of data?.services ?? []) {
					const item = latest.services.find(next => next.service === previous.service);
					if (JSON.stringify(item) !== JSON.stringify(previous)) delete unchanged[previous.service];
				}
				return unchanged;
			});
			setError("");
			const saved = latest.services.find(item => item.service === service);
			const next = setupStep(saved, agentIds);
			if (!saved || next.step !== 4) {
				result = {ok: false, message: next.message};
			} else {
				await api.checkService(slug, service);
				const shortage = modelShortfall(saved);
				result = shortage
					? {ok: false, message: t("Access works. {shortage}", {shortage})}
					: {ok: true, message: verified[service]};
			}
		} catch (cause) {
			result = {ok: false, message: errorText(cause, t("Could not check the service. Try again later."))};
		}
		setResults(current => ({...current, [service]: result}));
		setChecking(null);
		setBusy(false);
	};

	const history = data?.history ?? [];

	const connect = async (service: LoginService) => {
		setBusy(true);
		try {
			const {url, state} = await api.loginStart(slug, service);
			sessionStorage.setItem(`domovoi:${service}:${state}`, slug);
			window.location.assign(url);
		} catch (cause) {
			toast.add({type: "error", title: errorText(cause, t("Could not open {login}.", {login: logins[service]}))});
			setBusy(false);
		}
	};

	const createInvite = async (service: LoginService) => {
		setBusy(true);
		try {
			const {token} = await api.loginInvite(slug, service);
			setInvite({service, url: `${window.location.origin}/${service}/invite#${token}`});
		} catch (cause) {
			toast.add({type: "error", title: errorText(cause, t("Could not create a link for {login}.", {login: logins[service]}))});
		} finally {
			setBusy(false);
		}
	};

	const copyInvite = async () => {
		if (!invite) return;
		try {
			await navigator.clipboard.writeText(invite.url);
			toast.add({title: t("Link copied")});
		} catch {
			toast.add({type: "error", title: t("Select the link and copy it manually.")});
		}
	};

	const remove = async (service: ServiceName) => {
		setBusy(true);
		try {
			await api.removeService(slug, service);
			await load();
		} catch (cause) {
			toast.add({type: "error", title: errorText(cause, t("Could not disconnect the service."))});
			setBusy(false);
		}
	};

	return (
		<>
			<Panel note={t("Connect a service, set limits, and choose agents. Domovoi checks access without generating anything, spending credits, or using up runs.")}>
				{error ? <p role="alert">{error}</p> : null}
				{data && !data.configured ? (
					<p className={app.muted}>{t("Key encryption is not set up on the server.")}</p>
				) : null}
				<div>
					<Button variant="outline" disabled={busy} onClick={() => void load(invite?.service)}>
						{t("Refresh")}
					</Button>
				</div>
			</Panel>
			{data ? (
				<ul className={own.cards}>
					{services.map(({service, name, about}) => {
						const saved = data.services.find(item => item.service === service);
						const login = isLogin(service) && !saved ? service : null;
						const signIn = login === "tripo" ? data.tripoConfigured : login === "meshy" ? data.meshyConfigured : true;
						const link = login && invite?.service === login ? invite.url : "";
						const next = setupStep(saved, agentIds);
						const agents = saved?.agentIds.map(id => member(id)?.name).filter(Boolean).join(", ");
						const testing = checking === service;
						const result = testing ? undefined : results[service];
						const blocked = !data.configured || !signIn;
						const complete = next.step === 4 && !!result?.ok;
						const balance = balances[service];
						return (
							<li key={service} {...sheet} className={own.card}>
								<div className={setup.head}>
									<h3 className={app.h3}>{name}</h3>
									<span data-complete={complete}>
										{complete ? t("Checked") : t("Step {step} of 4 · {step2}", {step: next.step, step2: stepNames()[next.step - 1]})}
									</span>
								</div>
								<div className={setup.progress} data-complete={complete} aria-hidden="true">
									{stepNames().map((label, i) => (
										<span key={label} data-done={i < next.step - 1} />
									))}
								</div>
								<p className={app.muted}>{about}</p>
								{saved ? (
									<dl className={setup.summary}>
										<div>
											<dt>{t("Balance")}</dt>
											<dd>
												{!tellsBalance(service) ? t("Only on the service’s site") : balance === undefined ? t("Loading…")
													: typeof balance === "number" ? `${balance.toLocaleString(locale())} ${units[service]}` : balance}
											</dd>
										</div>
										<div>
											<dt>{t("Runs")}</dt>
											<dd>{saved.unlimited ? saved.used : t("{used} of {limit}", {used: saved.used, limit: saved.limit})}</dd>
										</div>
										<div>
											<dt>{t("Reserved")}</dt>
											<dd>{saved.unlimited ? `${saved.reserved} ${units[service]}` : t("{reserved} of {budget} {unit}", {reserved: saved.reserved, budget: saved.budget, unit: units[service]})}</dd>
										</div>
										<div>
											<dt>{t("Available")}</dt>
											<dd>{saved.unlimited ? t("While there are credits") : `${available(saved.budget, saved.reserved)} ${units[service]}`}</dd>
										</div>
										<div>
											<dt>{t("Agents")}</dt>
											<dd>{agents || t("No access")}</dd>
										</div>
										<div className={setup.wide}>
											<dt>{t("What to make with it")}</dt>
											<dd>{saved.purpose || t("Only what an issue or the project asks for")}</dd>
										</div>
									</dl>
								) : null}
								{login && !signIn ? (
									<p className={app.muted}>{t("Signing in to {login} is not set up on the server.", {login: logins[login]})}</p>
								) : login === "meshy" ? (
									<p className={app.muted}>
										{t("Meshy brings you back through the Domovoi app. Sign in on the computer where it is running and its local MCP is on at port 13036.")}
									</p>
								) : null}
								{!blocked && !testing && next.step === 4 && result ? (
									<CheckResult result={result} />
								) : !blocked && saved && !testing ? (
									<p className={setup.hint}>{next.message}</p>
								) : null}
								<div className={own.cardActions}>
									<Button
										size="sm"
										variant={saved && !result?.ok ? "default" : "outline"}
										disabled={busy || blocked}
										aria-busy={testing}
										onClick={() => {
											if (login) void connect(login);
											else if (next.step === 4) void check(service);
											else setEditing(service);
										}}
									>
										{testing ? t("Checking…") : login ? t("Sign in to {login}", {login: logins[login]}) : next.step === 4 && result
											? t("Check again") : actionNames()[next.step - 1]}
									</Button>
									{saved && next.step === 4 ? (
										<Button size="sm" variant="outline" disabled={busy || blocked} onClick={() => setEditing(service)}>
											{t("Configure")}
										</Button>
									) : null}
									{saved && tellsBalance(service) ? (
										<Button size="sm" variant="outline" disabled={busy || balance === undefined} onClick={() => void readBalance(service)}>
											{t("Refresh balance")}
										</Button>
									) : null}
									{login === "tripo" && signIn && data.configured ? (
										<Button size="sm" variant="outline" disabled={busy} onClick={() => void createInvite(login)}>
											{link ? t("Create a new link") : t("Invite by link")}
										</Button>
									) : null}
									{saved ? (
										<Confirm
											trigger={
												<Button size="sm" variant="ghost" disabled={busy}>
													{t("Disconnect")}
												</Button>
											}
											title={t("Disconnect {name}?", {name})}
											description={t("Agents will lose access. Domovoi will delete the keys and the run counter. The log and the reserved amounts will stay.")}
											action={t("Disconnect")}
											onConfirm={() => void remove(service)}
										/>
									) : null}
								</div>
								{login && link ? (
									<div className={app.stack}>
										<p className={app.muted}>
											{t("Send the link to the owner of the {login} account. It works for 10 minutes and for one sign-in only. A new link cancels the previous one.", {login: logins[login]})}
										</p>
										<code className={app.secret}>{link}</code>
										<div>
											<Button size="sm" variant="outline" disabled={busy} onClick={() => void copyInvite()}>
												{t("Copy link")}
											</Button>
										</div>
										<p className={app.muted}>{t("After the owner signs in, select “Refresh” to set the limits and agent access.")}</p>
									</div>
								) : null}
								{editing === service ? (
									<ServiceDialog
										service={service}
										name={name}
										saved={saved}
										close={() => setEditing(null)}
										initialStep={next.step === 4 ? 2 : next.step}
										check={() => check(service)}
										checking={testing}
										result={result}
									/>
								) : null}
							</li>
						);
					})}
				</ul>
			) : null}
			<Panel
				title={t("Limits")}
				note={t("Domovoi keeps a 20% margin of the budget and reserves the amount before a run, even if the request fails. Spending outside Domovoi is not in the log. Set limits with the provider too. The local MCP is open to programs on the computer with Domovoi.")}
			/>
			{history.length ? (
				<Panel title={t("Recent requests")}>
					<History runs={history} />
				</Panel>
			) : null}
		</>
	);
}

function ServiceDialog({
	service,
	name,
	saved,
	close,
	initialStep,
	check,
	checking,
	result,
}: {
	service: ServiceName;
	name: string;
	saved?: AgentService;
	close: () => void;
	initialStep: number;
	check: () => void;
	checking: boolean;
	result?: Check;
}) {
	const {slug, members} = useWorkspace();
	const agents = members.filter(m => m.kind === "app");
	const id = useId();
	const [step, setStep] = useState(initialStep);
	const dialog = useRef<HTMLDivElement>(null);
	useEffect(() => {
		dialog.current?.scrollTo(0, 0);
	}, [step]);
	const [key, setKey] = useState("");
	const [secret, setSecret] = useState("");
	const [limits, setLimits] = useState({
		limit: saved?.limit ?? 0,
		budget: saved?.budget ?? 0,
		perProject: saved?.perProject ?? 0,
		perIssue: saved?.perIssue ?? 0,
		perCall: saved?.perCall ?? 0,
	});
	const [unlimited, setUnlimited] = useState(saved?.unlimited ?? false);
	const [purpose, setPurpose] = useState(saved?.purpose ?? "");
	const [agentIds, setAgentIds] = useState(() =>
		agents.filter(a => saved?.agentIds.includes(a.id)).map(a => a.id)
	);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const used = saved?.used ?? 0;
	const reserved = saved?.reserved ?? 0;
	const draft = {...limits, unlimited, purpose, service, agentIds, used, reserved};
	const problem = limitProblem(draft);
	const suggestion = modelShortfall(draft);
	const scenario = service === "scenario";
	const needsKey = !saved || Boolean(key.trim() || secret.trim());
	const missingKey = needsKey && (!key.trim() || (scenario && !secret.trim()));
	const example = {elevenlabs: 40, gemini: 10, tripo: 200, meshy: 50, scenario: 20}[service];
	const remaining = count(Math.max(0, (limits.limit || 0) - used), ["run", "runs"]);
	const amount = available(limits.budget || 0, reserved);
	const perCall = Math.min(amount, limits.perProject, limits.perIssue, limits.perCall);

	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (busy || step === 4) return;
		if (step < 3) {
			setStep(step + 1);
			return;
		}
		setBusy(true);
		setError("");
		try {
			await api.saveService(slug, service, {
				...limits,
				unlimited,
				purpose: purpose.trim(),
				agentIds,
				key: key.trim() ? (scenario ? key.trim() + ":" + secret.trim() : key.trim()) : undefined,
			});
			setKey("");
			setSecret("");
			if (problem || !agentIds.length) {
				toast.add({title: agentIds.length ? t("Paid operations are paused") : t("Agents have no access")});
				close();
			} else {
				setStep(4);
			}
			check();
		} catch (cause) {
			setError(errorText(cause, t("Could not save the settings.")));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Dialog
			open
			onOpenChange={open => {
				if (!open && !busy) close();
			}}
		>
			<DialogContent ref={dialog} className={app.createDialog} showCloseButton={!busy} closeLabel={t("Close")}>
				<form className={app.createForm} onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>{name}</DialogTitle>
					</DialogHeader>
					<ol className={setup.steps} aria-label={t("Service setup")} aria-live="polite">
						{stepNames().map((title, index) => {
							const done = step > index + 1 || (step === 4 && !checking && result?.ok);
							return (
								<li key={title} aria-current={step === index + 1 ? "step" : undefined} data-done={done}>
									{done ? <CheckIcon aria-hidden="true" size={16} strokeWidth={1.5} /> : <span>{index + 1}</span>}
									{title}
								</li>
							);
						})}
					</ol>
					{step === 1 ? (
						<Field>
							<FieldLabel htmlFor={id + "-key"}>{t("API key")}</FieldLabel>
							<Input
								id={id + "-key"}
								type="password"
								autoComplete="new-password"
								required={needsKey}
								maxLength={scenario ? 255 : 512}
								value={key}
								onChange={event => setKey(event.target.value)}
								placeholder={saved ? t("Key saved") : undefined}
							/>
							{scenario ? (
								<>
									<FieldLabel htmlFor={id + "-secret"}>{t("API secret")}</FieldLabel>
									<Input
										id={id + "-secret"}
										type="password"
										autoComplete="new-password"
										maxLength={256}
										required={needsKey}
										value={secret}
										onChange={event => setSecret(event.target.value)}
									/>
								</>
							) : null}
							<FieldDescription>
								{saved ? service === "elevenlabs" ? t("Leave the fields empty to keep the current key. For the check, the key needs access to the subscription details. The key is saved after you choose agents. The server stores it encrypted. Agents never see it.") : t("Leave the fields empty to keep the current key. The key is saved after you choose agents. The server stores it encrypted. Agents never see it.") : service === "elevenlabs" ? t("For the check, the key needs access to the subscription details. The key is saved after you choose agents. The server stores it encrypted. Agents never see it.") : t("The key is saved after you choose agents. The server stores it encrypted. Agents never see it.")}
							</FieldDescription>
						</Field>
					) : null}
					{step === 2 ? (
						<label className={styles.check} htmlFor={id + "-unlimited"}>
							<Checkbox id={id + "-unlimited"} checked={unlimited} onCheckedChange={on => setUnlimited(on === true)} />
							{t("No limits: spend while there are credits")}
						</label>
					) : null}
					{step === 2 && unlimited ? (
						<>
							<p className={setup.hint}>
								{tellsBalance(service)
									? t("Before each operation Domovoi reads the balance. When it does not cover the operation, the request is not sent, and agents do the work without the service.")
									: t("This service does not tell Domovoi its balance: agents spend until the service itself refuses. Set a limit on its site if you need one.")}
							</p>
							{service === "gemini" ? (
								<p className={setup.warning}>{t("Gemini bills for what is used. Without limits here only the limits of your Google account hold.")}</p>
							) : null}
							<p className={app.muted}>{t("The limits you have set are kept and work again once you turn this off.")}</p>
						</>
					) : null}
					{step === 2 && !unlimited ? (
						<>
							<p className={setup.hint}>
								{t("{isLogin}Agents can use 80% of the total budget. Limits do not refill automatically.", {isLogin: isLogin(service) && t("The {login} account is connected. ", {login: logins[service]})})}
							</p>
							<p className={app.muted}>{pricing[service]}</p>
							{!saved?.budget && !used && !reserved ? (
								<div>
									<Button
										type="button"
										variant="outline"
										size="sm"
										onClick={() => setLimits({
											limit: 1,
											budget: Math.ceil(example * 5 / 4),
											perProject: example,
											perIssue: example,
											perCall: example,
										})}
									>
										{t("Example for one run")}
									</Button>
								</div>
							) : null}
							<div className={styles.fields}>
								{fields.map(field => (
									<Field key={field}>
										<FieldLabel htmlFor={id + field}>
											{fieldNames[field]}{field !== "limit" && ", " + units[service]}
										</FieldLabel>
										<Input
											id={id + field}
											type="number"
											min={0}
											max={field === "limit" ? 1000000 : 1000000000}
											step={1}
											required
											value={Number.isNaN(limits[field]) ? "" : limits[field]}
											onChange={event => setLimits({...limits, [field]: event.target.valueAsNumber})}
										/>
									</Field>
								))}
							</div>
							<p className={app.muted}>
								{rich("Runs used: {used}, reserved: {reserved} {unit}{br}Available after saving: {remaining} and {amount} {unit}", {used, reserved, unit: units[service], br: <br />, remaining, amount})}
							</p>
							<p className={app.muted}>
								{t("The chosen agents start paid operations on their own while these limits last. A run limit of zero stops new runs.")}
							</p>
							{problem || suggestion ? <p className={setup.warning} role="status">{problem || suggestion}</p> : null}
						</>
					) : null}
					{step === 3 ? (
						<>
							<Field>
								<FieldLabel htmlFor={id + "-purpose"}>{t("What to make with it")}</FieldLabel>
								<Textarea
									id={id + "-purpose"}
									rows={3}
									maxLength={1000}
									value={purpose}
									disabled={busy}
									placeholder={isLogin(service) ? t("For example: characters") : undefined}
									onChange={event => setPurpose(event.target.value)}
								/>
								<FieldDescription>
									{isLogin(service)
										? t("Agents make this with the service on their own, and everything else in Blender. Leave it empty, and they use the service only where an issue or the project asks for it.")
										: t("Agents make this with the service on their own, and everything else without it. Leave it empty, and they use the service only where an issue or the project asks for it.")}
								</FieldDescription>
							</Field>
							<div role="group" aria-labelledby={id + "-agents"}>
								<h3 id={id + "-agents"} className={app.h3}>{t("Who has access")}</h3>
								{!agents.length ? (
									<p className={app.muted}>{t("Save the settings and add an agent in “API and MCP”.")}</p>
								) : null}
								<div className={styles.checks}>
									{agents.map(agent => (
										<label key={agent.id} className={styles.check} htmlFor={id + agent.id}>
											<Checkbox
												id={id + agent.id}
												checked={agentIds.includes(agent.id)}
												disabled={busy}
												onCheckedChange={on =>
													setAgentIds(on ? [...agentIds, agent.id] : agentIds.filter(item => item !== agent.id))
												}
											/>
											{agent.name}
										</label>
									))}
								</div>
							</div>
							{!agentIds.length ? (
								<p className={setup.hint}>{t("If you choose no one, access stays closed.")}</p>
							) : problem ? (
								<p className={setup.warning}>{t("New paid operations are unavailable. {problem}", {problem})}</p>
							) : (
								<>
									<p className={setup.hint}>
										{unlimited ? t("Agents start operations on their own while there are credits.") : rich("For all agents together: {remaining} and {amount} {unit}{br}Agents start operations on their own, up to {perCall} {unit} each.", {remaining, amount, unit: units[service], br: <br />, perCall})}
									</p>
									<p className={app.muted}>{t("After saving, Domovoi checks access without generating anything or spending credits.")}</p>
								</>
							)}
						</>
					) : null}
					{step === 4 ? (
						checking ? <p role="status">{t("Checking access without spending credits…")}</p> : result ? (
							<>
								<CheckResult result={result} />
								<p className={app.muted}>
									{t("Settings saved. The check uses no runs or credits.{ok}", {ok: result.ok && !unlimited && t(" Before each run, Domovoi separately checks the cost and what is left of the project and issue limits.")})}
								</p>
							</>
						) : null
					) : null}
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						{step === 4 ? (
							<>
								{!result?.ok && !checking ? (
									<>
										{saved ? <Button type="button" variant="outline" onClick={() => setStep(2)}>{t("To settings")}</Button> : null}
										<Button type="button" variant="outline" onClick={check}>{t("Check again")}</Button>
									</>
								) : null}
								<Button type="button" onClick={close}>{result?.ok ? t("Done") : t("Back to list")}</Button>
							</>
						) : (
							<>
								{step > 1 && !(isLogin(service) && step === 2) ? (
									<Button type="button" variant="outline" disabled={busy} onClick={() => { setError(""); setStep(step - 1); }}>
										{step === 2 && saved ? t("Change key") : t("Back")}
									</Button>
								) : null}
								<Button type="submit" disabled={busy || (step === 1 && missingKey)} aria-busy={busy}>
									{step === 1 ? t("Next: limits") : step === 2 ? t("Choose agents") : !agentIds.length
										? t("Save without access") : problem ? t("Save without runs") : t("Save and check")}
								</Button>
							</>
						)}
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
