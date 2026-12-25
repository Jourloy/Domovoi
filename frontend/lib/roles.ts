/* The team of a project: who is in it, what each kind of role is for, and the way an issue takes through it. */
import type {Issue, PathStep, TeamRole, RoleInput, Skill} from "./api";
import {t} from "./language";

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

/** The role with the skill that gets the work of this kind; one that is off or has no agents gets none. */
export const skilled = (team: TeamRole[], skill: Skill) =>
	team.find(role => role.skill === skill && role.enabled && role.hands.length > 0);

/** Whom an issue may be given to. */
export const givable = (team: TeamRole[]) =>
	team.filter(role => role.enabled && role.hands.length > 0 && role.skill !== "lead" && role.skill !== "checker");

/** Agents that may do the issue when nobody is named: those of its role, or the lead. */
export function takersOf(team: TeamRole[], issue: Pick<Issue, "role">): TeamRole | undefined {
	return givable(team).find(role => roleKey(role) === issue.role?.id) ?? skilled(team, "lead");
}

export const inputOfRole = ({name, summary, craft, instructions, enabled, hands}: RoleInput): RoleInput =>
	({name, summary, craft, instructions, enabled, hands});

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

/**
 * The way of an ordinary issue through the project's path. `chosen` is the role it is for, `null` for none; `nameOf` names an
 * agent of a step that is not for the team.
 */
export function issueRoute(team: TeamRole[], path: PathStep[], chosen: TeamRole | null, nameOf: (id: string) => string): Stop[] {
	const lead = skilled(team, "lead");
	const checker = skilled(team, "checker");
	const named = (kind: PathStep["kind"]) => [...new Set(path.filter(step => step.kind === kind && !step.who && step.agentId).map(step => step.agentId!))];
	const names = (ids: string[]) => ids.map(nameOf).join(", ");
	const forTeam = (kind: PathStep["kind"]) => path.some(step => step.kind === kind && step.who);
	const has = (kind: PathStep["kind"]) => path.some(step => step.kind === kind);
	const stops = [you("start", t("Create an issue"), t("A couple of sentences is enough. You can choose a role or an agent right away, and then nobody changes it."), t("Your idea"), t("Description"))];
	if (has("groom")) {
		stops.push(by(forTeam("groom") ? lead : undefined, named("groom"), names(named("groom")), t("Grooming"), {
			key: "groom",
			label: givable(team).length ? t("Writes it up and chooses who does it") : t("Writes it up"),
			about: givable(team).length
				? t("Completes the description, says how to check the result, and picks a role by what you wrote under “When to give it work”.")
				: t("Completes the description and says how to check the result. If something is unclear, it asks you."),
			gets: t("Your issue, the project, the team"),
			gives: t("A clear issue"),
		}));
	}
	if (has("council")) {
		const members = [...new Set(path.filter(step => step.kind === "council").flatMap(step => step.memberIds))];
		stops.push(by(undefined, members, t("Council"), t("Council"), {
			key: "council",
			label: t("Give their opinions"),
			about: t("The participants leave their opinions in comments one by one, then one agent sums up, adds the decision to the description, and moves the issue."),
			gets: t("The issue"),
			gives: t("A decision"),
		}));
	}
	if (has("work")) {
		const role = forTeam("work") ? (chosen ?? lead) : undefined;
		stops.push(by(role, named("work"), names(named("work")), t("Work"), {
			key: "work",
			label: role && role === lead ? t("Does it itself") : t("Does the work"),
			about: !role
				? t("The path names the agent, so roles have no say here.")
				: role === lead
					? t("No role fits or none is needed, so the lead does the issue.")
					: role.hands.length > 1
						? t("Agents of the role take issues in turn and stand in for each other when one is out of its limit.")
						: t("Works by the description, with what you told this role."),
			gets: t("Description and comments"),
			gives: t("Changes in the project"),
		}));
	}
	if (has("review") && (named("review").length || checker)) {
		stops.push(by(forTeam("review") ? checker : undefined, named("review"), names(named("review")), t("Evaluation"), {
			key: "review",
			label: t("Scores the result"),
			about: t("Picks a few criteria and scores each one apart. Work below the threshold of the path goes back."),
			gets: t("Description and changes"),
			gives: t("A report with scores"),
		}));
	} else if (!checker) {
		stops.push({key: "checker", who: "slot", skill: "checker", faces: [], name: t("Checker"), label: t("Would score the result"), about: "", gets: "", gives: "", told: []});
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
			about: givable(team).length ? t("There are roles, but nobody checks their work before you.") : t("The lead writes issues up, does them and checks itself."),
			lacks: "checker",
		};
	return givable(team).length
		? {level: 3, title: t("Good"), about: t("The lead finds the right role, and another agent checks the result.")}
		: {level: 3, title: t("Good"), about: t("The lead does everything, and another agent checks the result.")};
}

/** Whether agents named in the path do what the team could. */
export const namesAgents = (path: PathStep[], team: TeamRole[]) =>
	path.some(step => !step.who && (step.kind === "groom" || step.kind === "work" || (step.kind === "review" && skilled(team, "checker"))));

/** The same path with its steps for the team. An evaluator stays by name while there is no checker. */
export function pathByTeam(path: PathStep[], team: TeamRole[]): PathStep[] {
	return path.map(step => {
		if (step.kind === "groom") return {...step, who: "lead"};
		if (step.kind === "work") return {...step, who: "performer"};
		if (step.kind === "review" && skilled(team, "checker")) return {...step, who: "checker"};
		return step;
	});
}
