"use client";

import {useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {SelectBox} from "@jourloy/00/cast/select";
import {Link} from "@/components/navigation";
import {api, errorText, type Model, type TeamRole} from "@/lib/api";
import {t} from "@/lib/language";
import {assetList, canDraw} from "@/lib/models";
import {countsAssets, kindOf, makerOf, modelQuality, modelRoute, roleName, shortRoute, type ModelKind, type Quality, type Stop} from "@/lib/roles";
import {AssetFields, type AssetDraft} from "./asset-fields";
import {announceIssuesChanged} from "./create-issue";
import {UserAvatar} from "./icons";
import {teamLink} from "./stage";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./team.module.css";
import videos from "./videos.module.css";

/** Who draws or builds it: the role of the team, or an agent chosen by hand. Without such a role it has to be chosen. */
export function PerformerField({
	kind,
	team,
	value,
	disabled,
	onChange,
}: {
	kind: ModelKind;
	team: TeamRole[];
	/** "" is the team. */
	value: string;
	disabled?: boolean;
	onChange: (agentId: string) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const maker = makerOf(team, kind);
	const agents = ws.members.filter(kind === "reference" ? canDraw : member => member.kind === "app");
	return (
		<Field>
			<FieldLabel htmlFor={id}>{kind === "reference" ? t("Who draws") : kind === "animation" ? t("Who animates") : t("Who builds")}</FieldLabel>
			<SelectBox
				id={id}
				value={value}
				disabled={disabled}
				onChange={onChange}
				options={[
					{value: "", label: maker ? t("The team: {name}", {name: roleName(maker)}) : t("Choose an agent")},
					...agents.map(agent => ({value: agent.id, label: agent.name})),
				]}
			/>
			{kind === "reference" && !agents.length ? (
				<p className={app.muted}>{t("Only Codex and Antigravity (Gemini) can draw. Connect one of them in the settings.")}</p>
			) : null}
		</Field>
	);
}

/** What the agents do and where a person is asked, a line each, and what the team lacks for it. The whole way is in the settings of the team. */
export function RoutePreview({kind, team, performerId, projectId}: {kind: ModelKind; team: TeamRole[]; performerId: string; projectId: string}) {
	const ws = useWorkspace();
	const performer = ws.member(performerId) ?? null;
	return <WhoDoesWhat stops={shortRoute(modelRoute(team, kind, performer))} quality={modelQuality(team, kind, performer)} projectId={projectId} />;
}

/** Who does the work, a line each, and what the team lacks for it. */
export function WhoDoesWhat({stops, quality, projectId}: {stops: Stop[]; quality: Quality; projectId: string}) {
	const ws = useWorkspace();
	const id = useId();
	return (
		<div className={styles.preview}>
			<p id={id} className={styles.previewTitle}>{t("Who does what")}</p>
			<ol className={styles.steps} aria-labelledby={id}>
				{stops.map(stop => (
					<li key={stop.key} data-who={stop.who}>
						<UserAvatar user={stop.who === "you" ? ws.viewer : (ws.member(stop.faces[0] ?? "") ?? null)} size="sm" />
						<span className={styles.stepName}>{stop.name}</span>
						<b>{stop.label}</b>
					</li>
				))}
			</ol>
			{quality.level < 3 ? (
				<p className={app.muted}>
					{quality.about}{" "}
					{ws.isOwner ? <Link href={teamLink(ws.slug, projectId)}>{t("Set up the team")}</Link> : null}
				</p>
			) : null}
		</div>
	);
}

/** What a person decides before the work begins. `performerId` "" is the team. */
export type Order = {performerId: string; assets: AssetDraft};
export const orderOf = (model?: Model): Order => ({
	performerId: model?.performer?.id ?? "",
	assets: {assetCount: model?.assetCount ?? 4, text: model?.requestedAssets.join("\n") ?? ""},
});

export function orderTrouble(kind: ModelKind, team: TeamRole[], {performerId, assets}: Order, variant = false): string | null {
	if (!performerId && !makerOf(team, kind)) return kind === "reference" ? t("Choose who draws.") : t("Choose who makes it.");
	return !variant && countsAssets(team, kind) ? assetList(assets.text, assets.assetCount).error : null;
}

export function orderInput(kind: ModelKind, team: TeamRole[], {performerId, assets}: Order, variant = false) {
	return {
		performerId: performerId || null,
		...(!variant && countsAssets(team, kind) && {
			assetCount: assets.assetCount,
			requestedAssets: assetList(assets.text, assets.assetCount).requestedAssets,
		}),
	};
}

export function OrderFields({
	kind,
	team,
	projectId,
	variant = false,
	value,
	disabled = false,
	onChange,
}: {
	kind: ModelKind;
	team: TeamRole[];
	projectId: string;
	/** A set repeats the assets of another one. */
	variant?: boolean;
	value: Order;
	disabled?: boolean;
	onChange: (value: Order) => void;
}) {
	return (
		<>
			<PerformerField kind={kind} team={team} value={value.performerId} disabled={disabled} onChange={performerId => onChange({...value, performerId})} />
			{!variant && countsAssets(team, kind) ? <AssetFields value={value.assets} disabled={disabled} onChange={assets => onChange({...value, assets})} /> : null}
			<RoutePreview kind={kind} team={team} performerId={value.performerId} projectId={projectId} />
		</>
	);
}

/** A description that has not been handed on yet: who does what, and the button that starts it. */
export function StartWork({model, team, busy, onStart}: {model: Model; team: TeamRole[]; busy: boolean; onStart: (order: ReturnType<typeof orderInput>) => void}) {
	const kind = kindOf(model);
	const variant = Boolean(model.variantOf);
	const [order, setOrder] = useState(() => orderOf(model));
	return (
		<div className={videos.verdict}>
			<OrderFields kind={kind} team={team} projectId={model.project.id} variant={variant} value={order} disabled={busy} onChange={setOrder} />
			<Button
				disabled={busy || !model.description.trim() || orderTrouble(kind, team, order, variant) !== null}
				onClick={() => onStart(orderInput(kind, team, order, variant))}
			>
				{t("Start work")}
			</Button>
		</div>
	);
}

/** Another agent for a model that is being made: it starts the stage over. */
export function PerformerDialog({model, team, onClose}: {model: Model; team: TeamRole[]; onClose: () => void}) {
	const ws = useWorkspace();
	const kind = kindOf(model);
	const [agentId, setAgentId] = useState(model.performer?.id ?? "");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			await api.updateModel(ws.slug, model.identifier, {performerId: agentId || null});
			announceIssuesChanged();
			onClose();
		} catch (cause) {
			setError(errorText(cause, t("Could not save the changes.")));
			setBusy(false);
		}
	};
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<form className={app.createForm} onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>{t("Who makes {identifier}", {identifier: model.identifier})}</DialogTitle>
						<DialogDescription>{t("Only this one changes, the team stays as it is. A new agent starts the stage over.")}</DialogDescription>
					</DialogHeader>
					<PerformerField kind={kind} team={team} value={agentId} disabled={busy} onChange={setAgentId} />
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>{t("Cancel")}</Button>
						<Button type="submit" disabled={busy || (!agentId && !makerOf(team, kind))} aria-busy={busy || undefined}>{t("Save")}</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
