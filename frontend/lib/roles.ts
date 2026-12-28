/* The team of a project: who is in it, what each kind of role is for, and the way an issue takes through it. */
import type {ArticleStage, AskRule, Automation, Model, ModelStage, PictureWay, PathStep, TeamRole, RoleInput, Roles, Skill, User} from "./api";
import {t} from "./language";
import type {ModelWay} from "./models";

/** What a role of a kind starts with, and what it is told apart from the owner's words. */
export type Template = {
	skill: Exclude<Skill, "lead">;
	/** The name a new role gets. */
	name: string;
	about: string;
	/** When to give work to it, for the lead. */
	summary: string;
	/** What the owner's instructions may be about. */
	hint: string;
};
export const templates: Template[] = [
	{
		skill: "artist",
		get name() { return t("Artist"); },
		get about() { return t("References, model sheets, key poses, icons"); },
		get summary() { return t("Pictures are needed: a reference, a model sheet, a texture, an icon, a concept."); },
		get hint() { return t("For example: the art guide is in docs/art, warm colors, thick outlines"); },
	},
	{
		skill: "modeller",
		get name() { return t("3D modeler"); },
		get about() { return t("Models and assets in Blender, saving them in the project"); },
		get summary() { return t("A 3D model or an asset has to be built or changed."); },
		get hint() { return t("For example: up to 8,000 triangles, export to FBX, models are in Content/Meshes"); },
	},
	{
		skill: "animator",
		get name() { return t("Animator"); },
		get about() { return t("Movement of models: walks, hits, idles"); },
		get summary() { return t("A model has to move."); },
		get hint() { return t("For example: 30 frames per second, walks are looped, the root does not move"); },
	},
	{
		skill: "checker",
		get name() { return t("Checker"); },
		get about() { return t("Scores the work of others before it gets to you"); },
		get summary() { return ""; },
		get hint() { return t("For example: open the page on a phone, look at the texture seams up close"); },
	},
	{
		skill: "developer",
		get name() { return t("Developer"); },
		get about() { return t("Code: features, fixes, tests"); },
		get summary() { return t("The code has to change: a feature, a fix, a test."); },
		get hint() { return t("For example: run the whole test suite before you finish"); },
	},
	{
		skill: "sound",
		get name() { return t("Sound designer"); },
		get about() { return t("Sounds, music and voices"); },
		get summary() { return t("A sound, music or a voice is needed."); },
		get hint() { return t("For example: mono WAV, 48 kHz, no music under dialogues"); },
	},
	{
		skill: "writer",
		get name() { return t("Editor"); },
		get about() { return t("Interface texts, descriptions, translations"); },
		get summary() { return t("Texts have to be written, corrected or translated."); },
		get hint() { return t("For example: address the player informally, no exclamation marks"); },
	},
	{
		skill: "researcher",
		get name() { return t("Researcher"); },
		get about() { return t("Finds facts and sources on the web for articles"); },
		get summary() { return t("Facts have to be found on the web and backed by sources."); },
		get hint() { return t("For example: official documentation first, no statistics older than three years"); },
	},
	{
		skill: "sales",
		get name() { return t("Sales manager"); },
		get about() { return t("Sorts out requests of clients and keeps their cards and letters in order"); },
		get summary() { return t("A request of a client has to be sorted out, or a letter to a client written."); },
		get hint() { return t("For example: we do not take projects shorter than a month, always ask about the deadline"); },
	},
	{
		skill: "custom",
		get name() { return t("Your own role"); },
		get about() { return t("You name it and say what it does"); },
		get summary() { return ""; },
		get hint() { return t("How this role works and what it has to know"); },
	},
];
export const templateOf = (skill: Skill) => templates.find(item => item.skill === skill);

/** The lead goes by the word of the reader's language until the owner renames it. */
export const roleName = (role: Pick<TeamRole, "name" | "skill">) =>
	role.skill === "lead" && role.name === "Lead" ? t("Lead agent") : role.name;

/** What an issue and other settings name a role by: a project's version goes by the role of the workspace. */
export const roleKey = (role: TeamRole) => role.baseId ?? role.id;

/** Who works in the project (`null`: outside of projects), the lead first: its own roles and those of the workspace it has no version of. */
export function teamOf(roles: TeamRole[], projectId: string | null): TeamRole[] {
	const own = projectId ? roles.filter(role => role.projectId === projectId) : [];
	const common = roles.filter(
		role =>
			!role.projectId &&
			!own.some(item => item.baseId === role.id || (item.skill === "lead" && role.skill === "lead"))
	);
	/** A version stands where the role of the workspace did. */
	const place = (role: TeamRole) => roles.findIndex(item => item.id === roleKey(role));
	return [...common, ...own].sort(
		(a, b) =>
			Number(b.skill === "lead") - Number(a.skill === "lead") ||
			place(a) - place(b)
	);
}

/**
 * The role with the skill that gets the work of this kind; one that is off or has no agents gets none.
 * Like `skilled` in the database: the project's own goes before that of the workspace, then the older one.
 */
export const skilled = (team: TeamRole[], skill: Skill): TeamRole | undefined =>
	team
		.filter(role => role.skill === skill && role.enabled && role.hands.length > 0)
		.sort((a, b) => Number(!a.projectId) - Number(!b.projectId) || (a.createdAt < b.createdAt ? -1 : 1))[0];

/** The agent that writes up an issue created in this status of the project, title and description, if there is one. */
export function writerOf(team: TeamRole[], automation: Pick<Automation, "agents" | "path" | "projects"> | null | undefined, projectId: string | null, statusId: string | undefined): string | null {
	if (!automation || !projectId || !automation.projects.includes(projectId)) return null;
	if (!automation.path.some(step => step.kind === "groom" && step.statusId === statusId)) return null;
	const agentId = skilled(team, "lead")?.hands[0].agentId;
	return automation.agents.find(agent => agent.id === agentId && agent.enabled)?.id ?? null;
}

/** Who sorts out new requests, like `deal_hand` in the database. */
export const sorterOf = (team: TeamRole[]) => skilled(team, "sales") ?? skilled(team, "lead");

/** Whom an issue may be given to. */
export const givable = (team: TeamRole[]) =>
	team.filter(role => role.enabled && role.hands.length > 0 && role.skill !== "lead" && role.skill !== "checker");

export const inputOfRole = ({name, summary, craft, instructions, enabled, hands, autoAccept, files, asks}: TeamRole): RoleInput =>
	({name, summary, craft, instructions, enabled, hands, autoAccept, files: files.map(file => file.id), asks});

/** Whether a role may ask another one while it works, like `may` in the API. */
export function askOf(from: TeamRole, to: TeamRole, standards: NonNullable<Roles["askStandards"]>): Omit<AskRule, "roleId"> {
	return (
		from.asks?.find(rule => rule.roleId === roleKey(to)) ??
		standards.find(rule => rule.from === from.skill && rule.to === to.skill) ?? {mode: "no", max: 1}
	);
}

/** A step of the way work takes: who has it, what comes in and out, and what the agent is told. */
export type Stop = {
	key: string;
	who: "you" | "role" | "agent" | "slot";
	/** The missing kind of role of a slot, or the kind of the role here. */
	skill?: Skill;
	role?: TeamRole;
	/** The agents of it, by id. */
	faces: string[];
	name: string;
	label: string;
	about: string;
	gets: string;
	gives: string;
	/** What the agent is told, in this order: the owner's own words are marked. */
	told: {text: string; own?: boolean}[];
};

const you = (key: string, label: string, about: string, gets: string, gives: string): Stop => ({
	key, who: "you", faces: [], name: t("You"), label, about, gets, gives, told: [],
});

function by(role: TeamRole | undefined, agents: string[], names: string, task: string, stop: Pick<Stop, "key" | "label" | "about" | "gets" | "gives">): Stop {
	return {
		...stop,
		who: role ? "role" : "agent",
		role,
		skill: role?.skill,
		faces: role ? role.hands.map(hand => hand.agentId) : agents,
		name: role ? roleName(role) : names,
		told: [
			{text: t("Domovoi’s own instructions")},
			...(role ? [{text: t("Role: {name}", {name: roleName(role)})}] : []),
			...(role?.instructions ? [{text: t("Your instructions"), own: true}] : []),
			{text: task},
		],
	};
}

/** The way of an ordinary issue through the team. `chosen` is the role it is for, `null` for none. */
export function issueRoute(team: TeamRole[], path: PathStep[], chosen: TeamRole | null): Stop[] {
	const lead = skilled(team, "lead");
	const checker = skilled(team, "checker");
	const has = (kind: PathStep["kind"]) => path.some(step => step.kind === kind);
	const stops = [you("start", t("Create an issue"), t("A couple of sentences is enough. You can choose a role or an agent right away, and then nobody changes it."), t("Your idea"), t("Description"))];
	if (has("groom")) {
		stops.push(by(lead, [], "", t("Grooming"), {
			key: "groom",
			label: givable(team).length ? t("Writes it up and chooses who does it") : t("Writes it up"),
			about: givable(team).length
				? t("Completes the description, says how to check the result, and picks a role by what you wrote under “When to give it work”.")
				: t("Completes the description and says how to check the result. If something is unclear, it asks you."),
			gets: t("Your issue, the project, the team"),
			gives: t("A clear issue"),
		}));
		if (has("work")) stops.push(you("give", t("Choose the agent"), t("Move the issue to the status of an agent, and it starts. Until then nobody takes it."), t("A clear issue"), t("The status of an agent")));
	}
	if (has("work")) {
		const agents = path.flatMap(step => (step.kind === "work" && step.agentId ? [step.agentId] : []));
		stops.push(by(chosen ?? undefined, agents, t("Agent"), t("Work"), {
			key: "work",
			label: t("Does the work"),
			about: !chosen
				? t("The agent whose status the issue is in does it. For an issue without a role it can be any agent of the project.")
				: chosen.hands.length > 1
					? t("The agent whose status the issue is in does it, with what you told this role.")
					: t("Works by the description, with what you told this role."),
			gets: t("Description and comments"),
			gives: t("Changes in the project"),
		}));
	}
	if (!checker) {
		stops.push({key: "checker", who: "slot", skill: "checker", faces: [], name: t("Checker"), label: t("Would score the result"), about: "", gets: "", gives: "", told: []});
	} else if (has("review")) {
		stops.push(by(checker, [], "", t("Evaluation"), {
			key: "review",
			label: t("Scores the result"),
			about: checker.autoAccept
				? t("Picks a few criteria and scores each one apart. Work below its threshold goes back, and after three returns you decide.")
				: t("Picks a few criteria and scores each one apart. It has no threshold, so it only reports and sends nothing back."),
			gets: t("Description and changes"),
			gives: t("A report with scores"),
		}));
	}
	stops.push(you("end", t("Look at the result"), t("The issue waits for you with a comment on what has changed."), t("A comment and commits"), t("Done, or what to change")));
	return stops;
}

/** How good the result is going to be with such a team, from 1 to 3, and whom it lacks. */
export type Quality = {level: 1 | 2 | 3; title: string; about: string; lacks?: Template["skill"]};

export function issueQuality(team: TeamRole[]): Quality {
	const checker = skilled(team, "checker");
	if (!checker)
		return {
			level: 2,
			title: t("Fine"),
			about: givable(team).length ? t("There are roles, but nobody checks their work before you.") : t("The lead writes issues up, but nobody checks the work before you."),
			lacks: "checker",
		};
	return givable(team).length
		? {level: 3, title: t("Good"), about: t("The lead finds the right role, and another agent checks the result.")}
		: {level: 3, title: t("Good"), about: t("The lead writes issues up, and another agent checks the result.")};
}

/* 3D models, sets, animations and references: the same rules are in the API (`models.rs`, `model_hand` in the database). */

export type ModelKind = "reference" | "model" | "set" | "animation";
export const kindOf = ({isReference, isSet, isAnimation}: Pick<Model, "isReference" | "isSet" | "isAnimation">): ModelKind =>
	isAnimation ? "animation" : isSet ? "set" : isReference ? "reference" : "model";

/** The role that makes the thing itself. Without one a person chooses an agent each time. */
export const makerOf = (team: TeamRole[], kind: ModelKind) =>
	kind === "reference" ? skilled(team, "artist") : (kind === "animation" && skilled(team, "animator")) || skilled(team, "modeller");

/** The skills that work on 3D models: their files go to the agents with the model. */
export const onModels: Skill[] = ["lead", "artist", "modeller", "animator", "checker"];
/** Whose work a person may let pass, and only finished models have scores. For the checker it is when it sends issues back. */
export const passes: Skill[] = ["artist", "modeller", "animator", "checker"];

/** Who does a stage of a model, for the stages that are not a person's. */
export function stageRole(team: TeamRole[], stage: ModelStage): TeamRole | undefined {
	if (stage === "brief" || stage === "planning" || stage === "parts") return skilled(team, "lead");
	if (stage === "asset_plan") return skilled(team, "lead") ?? skilled(team, "modeller");
	if (stage === "finding") return skilled(team, "lead") ?? makerOf(team, "animation");
	if (stage === "references" || stage === "motion_references") return skilled(team, "artist");
	if (stage === "animating" || stage === "saving_animation") return skilled(team, "animator") ?? skilled(team, "modeller");
	if (stage === "model_check") return skilled(team, "checker");
	return stage === "modeling" || stage === "saving" || stage === "assets" ? skilled(team, "modeller") : undefined;
}

/** The stages at which the thing itself is made: a person may choose an agent for them. */
export const isMaking = (model: Pick<Model, "stage" | "isReference">) =>
	["modeling", "saving", "animating", "saving_animation"].includes(model.stage) || (Boolean(model.isReference) && model.stage === "references");

/** What the way of a model has: what has been done already, and before that whom the team has for it. */
export function wayOf(team: TeamRole[], model: Model): ModelWay {
	const {stage, versions, performer} = model;
	const has = (...stages: ModelStage[]) => stages.includes(stage) || versions.some(version => !version.ofSet && stages.includes(version.stage));
	const ahead = ["idea", "brief", "finding", "source_review"].includes(stage) && Boolean(skilled(team, "artist"));
	return {
		briefed: has("brief") || (stage === "idea" && !model.variantOf && writesUp(team, kindOf(model), performer)),
		drawn: Boolean(model.isReference) || ahead || (model.isAnimation ? has("motion_references", "motion_review") : has("references", "references_review")),
		checked: Boolean(skilled(team, "checker")),
	};
}

/** The role whose word decides whether a review waits for a person. */
export function judgedRole(team: TeamRole[], model: Pick<Model, "stage" | "performer" | "isSet" | "isReference" | "assetCount">): TeamRole | undefined {
	const {stage, performer} = model;
	if (stage === "references_review") return (model.isReference && performer) || (model.isSet && !model.assetCount) ? undefined : skilled(team, "artist");
	if (stage === "motion_review") return skilled(team, "artist");
	if (performer) return undefined;
	return stage === "model_review" ? skilled(team, "modeller") : stage === "animation_review" ? stageRole(team, "animating") : undefined;
}

/** Who accepts finished models of the team. Without a modeler an agent is chosen for each, and a person accepts its work. */
export function modelsAcceptedBy(team: TeamRole[]): "you" | "checker" | "nobody" {
	const rule = skilled(team, "modeller")?.autoAccept?.rule;
	if (!rule) return "you";
	if (rule === "always") return "nobody";
	return skilled(team, "checker") ? "checker" : "you";
}

/** Whether the lead writes it up first: not for itself. */
export function writesUp(team: TeamRole[], kind: ModelKind, performer: Pick<User, "id"> | null = null) {
	const lead = skilled(team, "lead");
	if (!lead || kind === "animation") return false;
	const next = kind === "reference" && performer ? undefined : (skilled(team, "artist") ?? (kind === "set" ? lead : performer ? undefined : makerOf(team, kind)));
	const agents = next ? next.hands.map(hand => hand.agentId) : performer ? [performer.id] : [];
	return !agents.length || agents.some(agent => agent !== lead.hands[0].agentId);
}

/** Without pictures nobody sees the set before its assets are made, so their number is chosen in advance. */
export const countsAssets = (team: TeamRole[], kind: ModelKind) => {
	const artist = skilled(team, "artist");
	return kind === "set" && (!artist || Boolean(artist.autoAccept));
};

/** The way of a 3D model, a set, an animation or a reference through the team. `performer` is an agent chosen to make it. */
export function modelRoute(team: TeamRole[], kind: ModelKind, performer: User | null = null): Stop[] {
	const lead = skilled(team, "lead");
	const artist = skilled(team, "artist");
	const checker = skilled(team, "checker");
	const maker = makerOf(team, kind);
	const starts: Record<ModelKind, [string, string]> = {
		reference: [t("Say what to draw"), t("What it is, in what style and what for. Example pictures help.")],
		model: [t("Describe what to build"), t("What it is, its style and size, and what should move. Example pictures help.")],
		set: [t("Describe the idea of the set"), t("What the objects have in common and where they will stand. You can name the ones you need.")],
		animation: [t("Describe the motion"), t("Which model of the project should move and how.")],
	};
	const stops = [you("start", ...starts[kind], t("Your idea"), t("Description"))];
	const slot = (skill: Template["skill"], label: string) =>
		stops.push({key: skill, who: "slot", skill, faces: [], name: templateOf(skill)!.name, label, about: "", gets: "", gives: "", told: []});
	/** Whoever makes the thing: the agent chosen for it, the role, or a place for one. */
	const make = (stop: Pick<Stop, "key" | "label" | "about" | "gets" | "gives">, task: string, skill: Template["skill"]) =>
		performer
			? stops.push(by(undefined, [performer.id], performer.name, task, stop))
			: maker
				? stops.push(by(maker, [], "", task, stop))
				: slot(skill, t("You choose an agent every time"));
	const scored = maker?.autoAccept && maker.autoAccept.rule !== "always";
	/** A review by a person, unless the role passes without one. */
	const judge = (role: TeamRole | undefined, key: string, label: string, about: string, gets: string, gives: string) => {
		const auto = !performer || role !== maker ? role?.autoAccept : null;
		if (!auto || (auto.rule !== "always" && !checker)) stops.push({...you(key, label, about, gets, gives), role: performer && role === maker ? undefined : role});
	};

	if (writesUp(team, kind, performer)) {
		stops.push(by(lead, [], "", t("Brief"), {
			key: "brief",
			label: t("Writes the task up"),
			about: t("Looks at the project and turns your words into a task: the look, the sizes, the parts, the limits. If your words can mean two different things, it asks."),
			gets: t("Your description, the project"),
			gives: t("A brief"),
		}));
	}
	if (kind === "animation") {
		stops.push(by(lead ?? maker, performer && !lead && !maker ? [performer.id] : [], performer?.name ?? "", t("Finding a model"), {
			key: "finding",
			label: t("Finds the model"),
			about: t("Looks for the model in the project and shows a snapshot of it with the path to the file."),
			gets: t("Your description, the project"),
			gives: t("A snapshot and a path"),
		}));
		stops.push(you("source", t("Confirm the model"), t("Is it the one that should move? If not, say how to find the right one."), t("A snapshot"), t("Yes, or how to find it")));
	}
	if (kind === "reference") {
		make({
			key: "draw",
			label: t("Draws"),
			about: t("Draws the pictures one after another, each by the first, and describes in words what they cannot show."),
			gets: t("Description and brief"),
			gives: t("Pictures and a description"),
		}, t("References"), "artist");
	} else if (artist) {
		stops.push(by(artist, [], "", kind === "animation" ? t("Motion references") : t("References"), {
			key: "draw",
			label: kind === "animation" ? t("Draws key poses") : kind === "set" ? t("Draws the common style") : t("Draws the model sheet"),
			about: kind === "animation"
				? t("Draws the movement pose by pose from the snapshot of the model.")
				: kind === "set"
					? t("Draws a few objects of the set on one sheet: it decides how all of them look.")
					: t("Draws the model from all sides, its details and materials. The model is built from these pictures."),
			gets: kind === "animation" ? t("A snapshot and your description") : t("Description and brief"),
			gives: t("Pictures and a description"),
		}));
	} else slot("artist", t("Would draw it first"));
	if (kind === "reference" || artist) {
		judge(artist, "look", kind === "set" ? t("Accept the style and choose the assets") : t("Accept the pictures"), kind === "set"
			? t("You say how many assets the set needs and name those you want. The lead comes up with the rest.")
			: t("You accept the pictures or say what to change, and the artist draws them again."), t("Pictures and a description"), t("Yes, or what to change"));
	}
	if (kind === "reference") {
		stops.push(you("end", t("Use it"), t("Keep the reference as it is, or turn it into an issue, a 3D model, a set, or an animation."), t("Accepted pictures"), t("What to do next")));
		return stops;
	}
	if (kind === "set") {
		stops.push(by(lead ?? maker, performer && !lead && !maker ? [performer.id] : [], performer?.name ?? "", t("Set contents"), {
			key: "plan",
			label: t("Writes a task for each asset"),
			about: t("Takes the assets you named, comes up with the rest, and writes each modeler a task of its own in the common style."),
			gets: t("The accepted style and your list"),
			gives: t("A task per asset"),
		}));
		if (artist) {
			stops.push(by(artist, [], "", t("References"), {
				key: "sheets",
				label: t("Draws each asset"),
				about: artist.hands.length > 1
					? t("Agents of the role take the assets in turn and draw a model sheet for each in the common style. The modeler starts right after, without your review.")
					: t("Draws a model sheet for each asset in the common style. The modeler starts right after, without your review."),
				gets: t("The accepted style and a task"),
				gives: t("Pictures and a description"),
			}));
		}
	}
	if (kind === "model" && lead && !performer && maker && maker.hands.length > 1) {
		stops.push(by(lead, [], "", t("Splitting into sub-issues"), {
			key: "split",
			label: t("Splits the work"),
			about: t("The role has several agents, so the lead cuts the model into parts for them. One of them puts it together. A simple model is not split."),
			gets: t("Accepted pictures"),
			gives: t("A task per part"),
		}));
	}
	make(kind === "animation" ? {
		key: "make",
		label: t("Animates"),
		about: t("Moves the model in Blender by the poses and shows a video. Once accepted, saves the animation in the project."),
		gets: artist ? t("The model and the poses") : t("The model and your description"),
		gives: t("A video and files"),
	} : {
		key: "make",
		label: kind === "set" ? t("Builds an asset each") : t("Builds the model"),
		about: kind === "set" && maker && maker.hands.length > 1
			? t("Agents of the role take the assets in turn and build them side by side. Each saves its own in the project once it is accepted.")
			: t("Builds it in Blender and shows it from all sides. Once accepted, saves the files in the project."),
		gets: !artist ? t("Description and brief") : kind === "set" ? t("Pictures of the asset and its task") : t("Accepted pictures and the brief"),
		gives: t("A video, pictures and files"),
	}, kind === "animation" ? t("Animation") : t("Modeling"), kind === "animation" ? "animator" : "modeller");
	if (kind !== "animation") {
		if (checker) {
			stops.push(by(checker, [], "", t("Model evaluation"), {
				key: "check",
				label: t("Scores the model"),
				about: scored && !performer
					? t("Gives a score for each criterion. By these scores the model is accepted without you or goes back; after two returns you decide.")
					: t("Gives a score for each criterion and sends a weak model back, twice at most."),
				gets: t("The model and the pictures"),
				gives: t("A report with scores"),
			}));
		} else slot("checker", t("Would score the result"));
	}
	judge(maker, "end", kind === "set" ? t("Accept each asset") : t("Accept the result"), t("You accept it or say what to change. After that it is saved in the project."), t("A video, pictures and files"), t("Yes, or what to change"));
	return stops;
}

/** The same way in a few lines, for whoever starts the work: what comes out of the agents each time, and what a person decides then. */
export function shortRoute(stops: Stop[]): Stop[] {
	const steps = stops.filter(stop => stop.who !== "slot" && stop.key !== "start" && stop.key !== "check");
	return steps.filter((stop, index) =>
		stop.who === "you" ? steps[index - 1]?.who !== "you" : !steps[index + 1] || steps[index + 1].who === "you"
	);
}

/** How good a model, a set, an animation or a reference is going to be with such a team. */
export function modelQuality(team: TeamRole[], kind: ModelKind, performer: User | null = null): Quality {
	const has = (skill: Skill) => Boolean(skilled(team, skill));
	const good = (about: string): Quality => ({level: 3, title: t("Good"), about});
	const fine = (about: string, lacks: Template["skill"]): Quality => ({level: 2, title: t("Fine"), about, lacks});
	const poor = (about: string, lacks: Template["skill"]): Quality => ({level: 1, title: t("So-so"), about, lacks});
	if (kind === "reference")
		return has("artist")
			? good(t("The artist draws, you accept."))
			: poor(t("Nobody in the team draws. You will choose an agent every time, and it will not know your art guide."), "artist");
	if (!makerOf(team, kind))
		return poor(
			has("artist")
				? t("There will be pictures, but nobody in the team builds by them. You will choose an agent every time.")
				: t("Nobody draws and nobody builds. An agent you choose will work from words alone."),
			kind === "animation" ? "animator" : "modeller"
		);
	if (kind === "animation") {
		if (!has("artist")) return fine(t("The movement is made from your words, without poses to look at first."), "artist");
		return has("animator") ? good(t("You see the poses before the work on the animation starts.")) : fine(t("The 3D modeler animates too. A role of its own would know your rules for movement."), "animator");
	}
	if (!has("artist"))
		return poor(kind === "set"
			? t("Without a common picture every asset will look its own way, and you choose their number in advance.")
			: t("The model is built from words alone, so its look is a surprise."), "artist");
	if (!has("checker"))
		return fine(!performer && modelsAcceptedBy(team) === "nobody"
			? t("Pictures come first, but nobody checks the finished model: it is saved right away.")
			: t("Pictures come first, but nobody checks the model before you."), "checker");
	return good(t("Pictures come first, and the model is checked before it gets to you."));
}

/** Who does a stage of an article, like `article_hand` in the database. */
export function articleRole(team: TeamRole[], stage: ArticleStage, pictures: PictureWay[] = ["drawn", "found"]): TeamRole | undefined {
	const skills: Partial<Record<ArticleStage, Skill[]>> = {
		research: ["researcher", "lead", "writer"],
		plan: ["lead", "writer"],
		writing: ["writer", "lead"],
		localization: ["writer", "lead"],
		check: ["checker"],
		// Anybody can look for a picture, only an artist draws.
		pictures: pictures.includes("found") ? ["artist", "writer", "lead"] : pictures.includes("drawn") ? ["artist"] : [],
	};
	for (const skill of skills[stage] ?? []) {
		const role = skilled(team, skill);
		if (role) return role;
	}
}

/** The way of an article through the team. */
export function articleRoute(team: TeamRole[], {reviewPlan = true, translated = true, pictures = ["drawn", "found"]}: {reviewPlan?: boolean; translated?: boolean; pictures?: PictureWay[]} = {}): Stop[] {
	const stops = [you("start", t("Say what to write about"), t("The topic and your wishes in one field. You also choose how long the article takes to read and its languages."), t("Your idea"), t("Topic and wishes"))];
	const add = (stage: ArticleStage, task: string, stop: Omit<Parameters<typeof by>[4], "key">) =>
		stops.push(by(articleRole(team, stage, pictures), [], t("Nobody yet"), task, {key: stage, ...stop}));
	const slot = (skill: Template["skill"], label: string) =>
		stops.push({key: skill, who: "slot", skill, faces: [], name: templateOf(skill)!.name, label, about: "", gets: "", gives: "", told: []});
	add("research", t("Research"), {
		label: t("Finds facts"),
		about: t("Reads pages on the web and the knowledge of the project, and writes down facts with quotes. The app opens every page and checks that the quote is there."),
		gets: t("Topic and wishes, the knowledge"),
		gives: t("Facts with sources"),
	});
	if (!skilled(team, "researcher")) slot("researcher", t("Would search instead"));
	add("plan", t("Outline"), {
		label: t("Makes an outline"),
		about: t("Puts the facts in order: what each part says and what it relies on. If there are too few facts, sends the article back to be researched."),
		gets: t("Facts with sources"),
		gives: t("An outline"),
	});
	if (reviewPlan) stops.push(you("plan_review", t("Look at the outline"), t("It is easier to change an outline than a finished text. You can turn this step off for an article."), t("An outline"), t("Yes, or what to change")));
	add("writing", t("Writing"), {
		label: t("Writes the text"),
		about: t("Writes only from the facts found, without the web, and marks which fact each statement relies on."),
		gets: t("The outline, facts, samples of style"),
		gives: t("An article"),
	});
	if (skilled(team, "checker")) {
		add("check", t("Fact check"), {
			label: t("Checks the facts"),
			about: t("Compares every statement with its source and turns down what does not follow from it. Sends the text back, twice at most."),
			gets: t("An article and its sources"),
			gives: t("Notes, or a yes"),
		});
	} else slot("checker", t("Would check the facts"));
	const draws = Boolean(skilled(team, "artist")) && pictures.includes("drawn");
	if (articleRole(team, "pictures", pictures)) add("pictures", t("Pictures"), {
		label: draws ? (pictures.includes("found") ? t("Draws and finds pictures") : t("Draws pictures")) : t("Finds pictures"),
		about: t("A cover and pictures for the text, when you ask for them. Found ones come from sites with free pictures, with the author named under each."),
		gets: t("An article"),
		gives: t("An article with pictures"),
	});
	if (pictures.includes("drawn") && !skilled(team, "artist")) slot("artist", t("Would draw pictures"));
	stops.push(you("review", t("Read and accept"), t("You see the text with its sources. Correct it yourself or say what to change."), t("An article"), t("Yes, or what to change")));
	if (translated) add("localization", t("Translations"), {
		label: t("Translates"),
		about: t("Translates the accepted text. Domovoi checks that headings, numbers, links and sources are all in place."),
		gets: t("The accepted text"),
		gives: t("Translations"),
	});
	stops.push(you("end", t("Publish"), t("Now, later at a time you choose, or never. Domovoi sends the article to the blog in every language and looks at the pages."), t("The text in every language"), t("Pages in the blog")));
	return stops;
}

/** How good an article is going to be with such a team. */
export function articleQuality(team: TeamRole[]): Quality {
	if (!articleRole(team, "writing"))
		return {level: 1, title: t("So-so"), about: t("Nobody in the team can write. Give the editor or the lead an agent."), lacks: "writer"};
	if (!skilled(team, "checker")) return {level: 2, title: t("Fine"), about: t("Quotes are checked by the app, but nobody checks what the text makes of them."), lacks: "checker"};
	if (!skilled(team, "writer")) return {level: 2, title: t("Fine"), about: t("The lead writes too. An editor would know your rules for texts."), lacks: "writer"};
	return {level: 3, title: t("Good"), about: t("One agent finds the facts, another checks what the text makes of them.")};
}
