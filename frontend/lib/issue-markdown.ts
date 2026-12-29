import type {Comment, Issue, IssueBrief, User} from "./api";
import {formatDate, priorityNames} from "./format";
import {t} from "./language";

/** Titles and names are plain text, not Markdown. */
const plain = (text: string) => text.replace(/[\\`*[\]<]/g, "\\$&");

const person = (user: User) => plain(user.name || t("Member")) + (user.kind === "app" ? ` (${t("agent")})` : "");

const brief = (issue: IssueBrief) => `${issue.identifier} ${plain(issue.title)}`;

/** An issue as a file to keep or to give to somebody: its properties, description, sub-issues and comments. */
export function issueMarkdown({issue, children, comments, url}: {
	issue: Issue;
	children: IssueBrief[];
	comments: Comment[];
	/** The address of the issue. */
	url: string;
}): string {
	// Outside the site nothing opens "attachment:<id>", and signed links expire: a file leads to the issue.
	const body = (text: string) =>
		text.trim().replace(/!?\[((?:\\.|[^\]\\\n])*)\]\(attachment:[^\s)]+\)/g, (_, caption: string) => `[${caption || issue.identifier}](${url})`);
	const {assignee, role, labels, project, client, parent, blockedBy, dueDate} = issue;
	const properties: [string, string | false | null | undefined][] = [
		[t("Status"), plain(issue.status.name)],
		[t("Priority"), issue.priority !== 0 && priorityNames[issue.priority]],
		[t("Assignee"), assignee && person(assignee)],
		[t("Role"), role && plain(role.name)],
		[t("Labels"), labels.map(label => plain(label.name)).join(", ")],
		[t("Project"), project && plain(project.name)],
		[t("Client"), client && [client.contact?.name, client.deal && `${client.deal.identifier} ${client.deal.title}`].filter(part => typeof part === "string").map(plain).join(", ")],
		[t("Waits for"), blockedBy?.map(brief).join(", ")],
		// A day without a time is read as UTC and may become the day before.
		[t("Due date"), dueDate && formatDate(`${dueDate}T00:00`)],
		[t("Created"), `${formatDate(issue.createdAt)}, ${person(issue.creator)}`],
		[t("Link"), `<${url}>`],
	];
	const comment = (level: string, {author, createdAt, body: text}: Comment) =>
		`${level} ${person(author)} · ${formatDate(createdAt)}\n\n${body(text)}`;
	const threads = comments
		.filter(root => !root.parentId)
		.flatMap(root => [comment("###", root), ...comments.filter(reply => reply.parentId === root.id).map(reply => comment("####", reply))]);

	return [
		`# ${brief(issue)}`,
		parent && t("Sub-issue of {identifier}", {identifier: brief(parent)}),
		properties.filter(([, value]) => value).map(([name, value]) => `- **${name}:** ${value}`).join("\n"),
		body(issue.description),
		children.length > 0 && `## ${issue.kind === "goal" ? t("Steps to the goal") : t("Sub-issues")}`,
		children.map(child => `- [${child.status.type === "completed" ? "x" : " "}] ${brief(child)} — ${plain(child.status.name)}`).join("\n"),
		threads.length > 0 && `## ${t("Discussion")}`,
		...threads,
	].filter(Boolean).join("\n\n") + "\n";
}
