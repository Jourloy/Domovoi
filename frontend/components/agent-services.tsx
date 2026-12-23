"use client";

import {useCallback, useEffect, useId, useRef, useState, type FormEvent} from "react";
import {CheckIcon} from "lucide-react";
import {Button} from "@jourloy/00/ui/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {toast} from "@jourloy/00/ui/toast";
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
import {available, limitProblem, modelShortfall, setupStep} from "@/lib/service-setup";
import {Confirm} from "./confirm";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./automation.module.css";
import setup from "./agent-services.module.css";

const services = [
	{
		service: "elevenlabs",
		name: "ElevenLabs",
		about: "Voice lines up to 500 characters and sound effects up to 10 seconds.",
	},
	{
		service: "gemini",
		name: "Gemini",
		about: "References and textures in 1K, dialogue and translations. Up to 2,000 characters per request.",
	},
	{
		service: "tripo",
		name: "Tripo Studio · MCP",
		about: "Models from text and images, segmentation, mesh simplification, UV, textures, PBR, rigs, and motion.",
	},
	{
		service: "meshy",
		name: "Meshy · MCP",
		about: "Models from text and images, remeshing, textures, rigs, library animations, and motion from text.",
	},
	{
		service: "scenario",
		name: "Scenario",
		about: "Training a model on references prepared in Scenario and generating images in the style of the game.",
	},
] as const;

const units = {
	elevenlabs: "credits",
	gemini: "US¢",
	tripo: "credits",
	meshy: "credits",
	scenario: "CU",
};

const pricing = {
	elevenlabs:
		"Effects cost 40 credits per second. Voice lines are counted at one credit per character. See ElevenLabs for voice surcharges.",
	gemini: "Each text request reserves 1 US cent, each image 10 cents. The final price depends on the number of tokens.",
	tripo: "The estimate for Studio is approximate. Creating a model reserves 200 credits, options included. See Studio for the exact price.",
	meshy: "The price with the most expensive options is reserved: 50 credits for a model from an image, 35 from text. The Meshy balance must cover the whole remaining budget.",
	scenario:
		"Before each run, Domovoi asks Scenario for the price in compute units and rounds it up.",
};

const fields = [
	["limit", "Run limit"],
	["budget", "Total budget"],
	["perProject", "Per project"],
	["perIssue", "Per issue"],
	["perCall", "Per operation"],
] as const;

const steps = ["Connection", "Limits", "Agents", "Check"];
const actions = ["Connect", "Set limits", "Choose agents", "Check access"];

const verified = {
	elevenlabs: "The key works. ElevenLabs returned the subscription details. Make sure the key allows speech and sound effects.",
	gemini: "The key works. The Gemini text model supports generation.",
	tripo: "Tripo Studio offers the MCP tools for creating models. Check the balance in Studio before a run.",
	meshy: "Meshy offers the MCP tools for creating models, and the balance covers the remaining budget.",
	scenario: "Scenario accepted the key and the secret. The cost depends on the model and the request.",
};

type Check = {ok: boolean; message: string};

function CheckResult({result}: {result: Check}) {
	return (
		<div className={setup.result} data-ok={result.ok} role="status">
			<strong>{result.ok ? "The service is ready" : "Check failed"}</strong>
			<p>{result.message}</p>
		</div>
	);
}

const operations: Record<string, string> = {
	elevenlabs_speech: "Voice line",
	elevenlabs_sound: "Sound effect",
	gemini_text: "Text",
	gemini_image: "Image",
	meshy_text_to_3d_preview: "Model from text",
	meshy_text_to_3d_refine: "Texture for a model from text",
	meshy_image_to_3d: "Model from an image",
	meshy_multi_image_to_3d: "Model from several images",
	meshy_texture_model: "Texture",
	meshy_remesh_model: "Remesh",
	meshy_check_rigging: "Rig check",
	meshy_rig_model: "Rig",
	meshy_animate_model: "Animation",
	meshy_text_to_motion: "Motion from text",
	meshy_text_to_image: "Image",
	meshy_image_to_image: "Image from an image",
	meshy_image_to_relief: "Relief",
	meshy_resize_model: "Model size",
	meshy_download_model: "Model download",
	scenario_train: "Model training",
	scenario_generate: "Image",
	tripo_text_to_model: "Model from text",
	tripo_image_to_model: "Model from an image",
	tripo_multiview_to_model: "Model from several views",
	tripo_texture_model: "Texture",
	tripo_rig_model: "Rig",
	tripo_text_to_motion: "Motion from text",
	tripo_retarget_model: "Motion retargeting",
	tripo_smart_low_poly_model: "Mesh simplification",
	tripo_generate_pbr: "PBR materials",
	tripo_uv_unwrap: "UV unwrap",
	tripo_segment_model: "Model segmentation",
	tripo_texture_upscale: "Texture upscale",
	tripo_complete_model: "Part completion",
	tripo_create_image_upload_grant: "Reference upload",
	tripo_export_model: "Model export",
};

const logins: Record<LoginService, string> = {tripo: "Tripo", meshy: "Meshy"};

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
						{member(run.agentId)?.name ?? "Agent"} · {run.project ?? "No project"}
					</span>
					<span title={run.operation}>
						{services.find(item => item.service === run.service)?.name} ·{" "}
						{operations[run.operation] ?? run.operation}
					</span>
					<span className={app.muted}>
						{new Date(run.createdAt).toLocaleString("en-US")}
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
	const load = useCallback(async (invited?: LoginService) => {
		setBusy(true);
		setResults({});
		try {
			const result = await api.services(slug);
			setData(result);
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
			setError(errorText(cause, "Could not load the service settings."));
		} finally {
			setBusy(false);
		}
	}, [slug]);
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
					? {ok: false, message: "Access works. " + shortage}
					: {ok: true, message: verified[service]};
			}
		} catch (cause) {
			result = {ok: false, message: errorText(cause, "Could not check the service. Try again later.")};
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
			toast.add({type: "error", title: errorText(cause, `Could not open ${logins[service]}.`)});
			setBusy(false);
		}
	};

	const createInvite = async (service: LoginService) => {
		setBusy(true);
		try {
			const {token} = await api.loginInvite(slug, service);
			setInvite({service, url: `${window.location.origin}/${service}/invite#${token}`});
		} catch (cause) {
			toast.add({type: "error", title: errorText(cause, `Could not create a link for ${logins[service]}.`)});
		} finally {
			setBusy(false);
		}
	};

	const copyInvite = async () => {
		if (!invite) return;
		try {
			await navigator.clipboard.writeText(invite.url);
			toast.add({title: "Link copied"});
		} catch {
			toast.add({type: "error", title: "Select the link and copy it manually."});
		}
	};

	const remove = async (service: ServiceName) => {
		setBusy(true);
		try {
			await api.removeService(slug, service);
			await load();
		} catch (cause) {
			toast.add({type: "error", title: errorText(cause, "Could not disconnect the service.")});
			setBusy(false);
		}
	};

	return (
		<section className={setup.services} aria-labelledby="services-title">
			<div className={app.inline}>
				<h2 id="services-title" className={app.h2}>Agent services</h2>
				<Button variant="outline" disabled={busy} onClick={() => void load(invite?.service)}>
					Refresh
				</Button>
			</div>
			<p className={app.lead}>
				Connect a service, set limits, and choose agents. Domovoi checks access
				without generating anything, spending credits, or using up runs.
			</p>
			{error ? <p role="alert">{error}</p> : null}
			{data && !data.configured ? (
				<p className={app.muted}>Key encryption is not set up on the server.</p>
			) : null}
			{data ? (
				<ul className={setup.list}>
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
						return (
							<li key={service} className={setup.service}>
								<div className={setup.head}>
									<h3 className={app.h3}>{name}</h3>
									<span data-complete={complete}>
										{complete ? "Checked" : `Step ${next.step} of 4 · ${steps[next.step - 1]}`}
									</span>
								</div>
								<div className={setup.progress} data-complete={complete} aria-hidden="true">
									{steps.map((label, i) => (
										<span key={label} data-done={i < next.step - 1} />
									))}
								</div>
								<p className={app.muted}>{about}</p>
								{saved ? (
									<dl className={setup.summary}>
										<div>
											<dt>Runs</dt>
											<dd>{saved.used} of {saved.limit}</dd>
										</div>
										<div>
											<dt>Reserved</dt>
											<dd>{saved.reserved} of {saved.budget} {units[service]}</dd>
										</div>
										<div>
											<dt>Available</dt>
											<dd>{available(saved.budget, saved.reserved)} {units[service]}</dd>
										</div>
										<div>
											<dt>Agents</dt>
											<dd>{agents || "No access"}</dd>
										</div>
									</dl>
								) : null}
								{login && !signIn ? (
									<p className={app.muted}>Signing in to {logins[login]} is not set up on the server.</p>
								) : login === "meshy" ? (
									<p className={app.muted}>
										Meshy brings you back through the Domovoi app. Sign in on the computer where it is running
										and its local MCP is on at port 13036.
									</p>
								) : null}
								{!blocked && !testing && next.step === 4 && result ? (
									<CheckResult result={result} />
								) : !blocked && saved && !testing ? (
									<p className={setup.hint}>{next.message}</p>
								) : null}
								<div className={setup.actions}>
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
										{testing ? "Checking…" : login ? `Sign in to ${logins[login]}` : next.step === 4 && result
											? "Check again" : actions[next.step - 1]}
									</Button>
									{saved && next.step === 4 ? (
										<Button size="sm" variant="outline" disabled={busy || blocked} onClick={() => setEditing(service)}>
											Configure
										</Button>
									) : null}
									{login === "tripo" && signIn && data.configured ? (
										<Button size="sm" variant="outline" disabled={busy} onClick={() => void createInvite(login)}>
											{link ? "Create a new link" : "Invite by link"}
										</Button>
									) : null}
									{saved ? (
										<Confirm
											trigger={
												<Button size="sm" variant="ghost" disabled={busy}>
													Disconnect
												</Button>
											}
											title={"Disconnect " + name + "?"}
											description="Agents will lose access. Domovoi will delete the keys and the run counter. The log and the reserved amounts will stay."
											action="Disconnect"
											onConfirm={() => void remove(service)}
										/>
									) : null}
								</div>
								{login && link ? (
									<div className={app.stack}>
										<p className={app.muted}>
											Send the link to the owner of the {logins[login]} account. It works for 10 minutes and for
											one sign-in only. A new link cancels the previous one.
										</p>
										<code className={app.secret}>{link}</code>
										<div>
											<Button size="sm" variant="outline" disabled={busy} onClick={() => void copyInvite()}>
												Copy link
											</Button>
										</div>
										<p className={app.muted}>After the owner signs in, select “Refresh” to set the limits and agent access.</p>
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
			<p className={app.muted}>
				Domovoi keeps a 20% margin of the budget and reserves the amount before a run, even if
				the request fails. Spending outside Domovoi is not in the log. Set limits
				with the provider too. The local MCP is open to programs on the computer with Domovoi.
			</p>
			{history.length ? (
				<>
					<h3 className={app.h3}>Recent requests</h3>
					<History runs={history} />
				</>
			) : null}
		</section>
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
	const [agentIds, setAgentIds] = useState(() =>
		agents.filter(a => saved?.agentIds.includes(a.id)).map(a => a.id)
	);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const used = saved?.used ?? 0;
	const reserved = saved?.reserved ?? 0;
	const draft = {...limits, service, agentIds, used, reserved};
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
				agentIds,
				key: key.trim() ? (scenario ? key.trim() + ":" + secret.trim() : key.trim()) : undefined,
			});
			setKey("");
			setSecret("");
			if (problem || !agentIds.length) {
				toast.add({title: agentIds.length ? "Paid operations are paused" : "Agents have no access"});
				close();
			} else {
				setStep(4);
			}
			check();
		} catch (cause) {
			setError(errorText(cause, "Could not save the settings."));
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
			<DialogContent ref={dialog} className={app.createDialog} showCloseButton={!busy} closeLabel="Close">
				<form className={app.createForm} onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>{name}</DialogTitle>
					</DialogHeader>
					<ol className={setup.steps} aria-label="Service setup" aria-live="polite">
						{steps.map((title, index) => {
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
							<FieldLabel htmlFor={id + "-key"}>API key</FieldLabel>
							<Input
								id={id + "-key"}
								type="password"
								autoComplete="new-password"
								required={needsKey}
								maxLength={scenario ? 255 : 512}
								value={key}
								onChange={event => setKey(event.target.value)}
								placeholder={saved ? "Key saved" : undefined}
							/>
							{scenario ? (
								<>
									<FieldLabel htmlFor={id + "-secret"}>API secret</FieldLabel>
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
								{saved ? "Leave the fields empty to keep the current key. " : ""}
								{service === "elevenlabs" ? "For the check, the key needs access to the subscription details. " : ""}
								The key is saved after you choose agents. The server stores it encrypted.
								Agents never see it.
							</FieldDescription>
						</Field>
					) : null}
					{step === 2 ? (
						<>
							<p className={setup.hint}>
								{isLogin(service) && `The ${logins[service]} account is connected. `}
								Agents can use 80% of the total budget. Limits do not refill automatically.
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
										Example for one run
									</Button>
								</div>
							) : null}
							<div className={styles.fields}>
								{fields.map(([field, label]) => (
									<Field key={field}>
										<FieldLabel htmlFor={id + field}>
											{label}{field !== "limit" && ", " + units[service]}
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
								Runs used: {used}, reserved: {reserved} {units[service]}
								<br />
								Available after saving: {remaining} and {amount} {units[service]}
							</p>
							<p className={app.muted}>
								The chosen agents start paid operations on their own while these limits last.
								A run limit of zero stops new runs.
							</p>
							{problem || suggestion ? <p className={setup.warning} role="status">{problem || suggestion}</p> : null}
						</>
					) : null}
					{step === 3 ? (
						<>
							<div role="group" aria-labelledby={id + "-agents"}>
								<h3 id={id + "-agents"} className={app.h3}>Who has access</h3>
								{!agents.length ? (
									<p className={app.muted}>Save the settings and add an agent on the “Agents” tab.</p>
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
								<p className={setup.hint}>If you choose no one, access stays closed.</p>
							) : problem ? (
								<p className={setup.warning}>New paid operations are unavailable. {problem}</p>
							) : (
								<>
									<p className={setup.hint}>
										For all agents together: {remaining} and {amount} {units[service]}
										<br />
										Agents start operations on their own, up to {perCall} {units[service]} each.
									</p>
									<p className={app.muted}>After saving, Domovoi checks access without generating anything or spending credits.</p>
								</>
							)}
						</>
					) : null}
					{step === 4 ? (
						checking ? <p role="status">Checking access without spending credits…</p> : result ? (
							<>
								<CheckResult result={result} />
								<p className={app.muted}>
									Settings saved. The check uses no runs or credits.
									{result.ok && " Before each run, Domovoi separately checks the cost and what is left of the project and issue limits."}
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
										{saved ? <Button type="button" variant="outline" onClick={() => setStep(2)}>To settings</Button> : null}
										<Button type="button" variant="outline" onClick={check}>Check again</Button>
									</>
								) : null}
								<Button type="button" onClick={close}>{result?.ok ? "Done" : "Back to list"}</Button>
							</>
						) : (
							<>
								{step > 1 && !(isLogin(service) && step === 2) ? (
									<Button type="button" variant="outline" disabled={busy} onClick={() => { setError(""); setStep(step - 1); }}>
										{step === 2 && saved ? "Change key" : "Back"}
									</Button>
								) : null}
								<Button type="submit" disabled={busy || (step === 1 && missingKey)} aria-busy={busy}>
									{step === 1 ? "Next: limits" : step === 2 ? "Choose agents" : !agentIds.length
										? "Save without access" : problem ? "Save without runs" : "Save and check"}
								</Button>
							</>
						)}
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
