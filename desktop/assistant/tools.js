// What an AI assistant of the owner, such as a ChatGPT dot, can do through this app: the tools of the desktop app's MCP server
// (src/mcp.js) but those of agents at their stages and the paid services, and what only a person may start there. The API has
// the last word: `OPEN` in backend/src/assistants.rs lists what it lets an assistant do.
const { COMMANDS } = require('../src/commands');
const mcp = require('../src/mcp');

const text = { type: 'string' };
const many = { type: 'string', multiple: true };
const call = async (app, method, at, body) => app.request(method, await app.ws(at), body);

// Without a name the API takes the only project there is, or says that one has to be named.
async function projectId(app, name) {
  if (name === undefined) return undefined;
  const { projects } = await call(app, 'GET', '');
  const found = projects.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (!found) throw new Error(`There is no project "${name}" for you. Choose from: ${projects.map((p) => p.name).join(', ') || 'none yet'}.`);
  return found.id;
}

const list = (kind) => async (app, v) => {
  const query = new URLSearchParams(v.project && { project: await projectId(app, v.project) });
  return (await call(app, 'GET', `/${kind}?${query}`))[kind].map((x) => ({ id: x.identifier, title: x.title, project: x.project.name, stage: x.stage }));
};

async function createArticle(app, v) {
  const { article: a } = await call(app, 'POST', '/articles', {
    projectId: await projectId(app, v.project),
    topic: v.topic,
    minutes: v.minutes ?? 5,
    language: v.language,
    languages: v.translation ?? [],
    reviewPlan: v['review-plan'] ?? false,
    showSources: v['show-sources'],
    pictures: v.picture ?? [],
    publishAt: v['publish-at'],
    start: v.start ?? false,
  });
  return { id: a.identifier, stage: a.stage, words: a.words };
}

async function createVideo(app, v) {
  const { video } = await call(app, 'POST', '/videos', { projectId: await projectId(app, v.project), title: v.title, idea: v.text ?? '', format: v.format ?? 'video', publishAt: v['publish-at'] });
  return { id: video.identifier, stage: video.stage };
}

const PROJECT = { project: { description: 'Project name; can be left out when you have only one.' } };
const TIME = { description: 'When it is to go out, like 2026-12-01T10:00:00Z.' };
const flag = { type: 'boolean' };
const OWN = {
  list_articles: { reads: true, args: PROJECT, about: 'Articles for the blogs of the projects, with their stages.', command: { run: list('articles'), options: { project: text } } },
  create_article: {
    needs: ['topic', 'language'],
    args: {
      ...PROJECT,
      topic: { description: 'What the article is about, what to consider and how to write.' },
      minutes: { type: 'integer', minimum: 1, description: 'How long it takes to read, 5 when absent.' },
      language: { description: 'Two-letter code of the language it is written in.' },
      translation: { description: 'Codes of the languages it is translated into after the owner accepts it.' },
      picture: { description: 'Pictures the owner\'s agents add: drawn, found (free ones from the web) or both.' },
      review_plan: { description: 'The owner looks at the plan before the agents write the text.' },
      show_sources: { description: 'Whether readers see the sources, true when absent.' },
      publish_at: TIME,
      start: { description: 'true: the owner\'s agents research and write it at once. Otherwise it is an idea you can write up yourself.' },
    },
    about: 'Start an article for the blog of a project. To write it yourself: create it without start, save the text with add_article_version, add a cover with set_article_cover and hand it to the owner with submit_article.',
    command: { run: createArticle, options: { project: text, topic: text, minutes: text, language: text, translation: many, picture: many, 'review-plan': flag, 'show-sources': flag, 'publish-at': text, start: flag } },
  },
  list_videos: { reads: true, args: PROJECT, about: 'Videos of the projects, with their stages.', command: { run: list('videos'), options: { project: text } } },
  create_video: {
    needs: ['title'],
    args: { ...PROJECT, text: { description: 'The idea of the video, Markdown.' }, format: { enum: ['video', 'short', 'stream'], description: 'video when absent.' }, publish_at: TIME },
    about: 'Write down an idea of a video. The owner starts the work on it.',
    command: { run: createVideo, options: { project: text, title: text, text, format: text, 'publish-at': text } },
  },
  list_models: { reads: true, args: PROJECT, about: '3D models, animations and sets of the projects, with their stages.', command: { run: list('models'), options: { project: text } } },
};

// Name → what differs from the tool of the desktop app.
const THEIRS = {
  get_workspace: { about: 'Your name here, the issue key, statuses, the projects you work with, labels, members and roles of the team.' },
  list_issues: {},
  get_issue: {},
  create_issue: {},
  update_issue: {},
  delete_issue: {},
  add_comment: { without: ['question'] }, // marks an issue as waiting for the owner, which only agents at work need
  edit_comment: {},
  get_measurement: {},
  get_build: {},
  get_video: {},
  get_model: {},
  create_model: { without: ['approval'], about: 'Start a 3D model, an animation or a set of 3D assets, only when the owner has asked for it. Their agents draw its references, build it and save it in the project; the owner accepts it.' },
  get_article: {},
  add_article_version: { about: 'Save a new version of the text of an article: of an idea you write up yourself, or of one that waits for the owner. title, slug and description are needed too.' },
  read_page: {},
  find_free_pictures: {},
  add_article_picture: { about: 'Take a found picture for the text of an article: put the markdown of the answer into the text. Its author and licence are shown under it by themselves.' },
  set_article_cover: {},
  submit_article: { about: 'Hand an article on: with a text it goes to the owner, who accepts it; an idea without one goes to the owner\'s agents, who research and write it.' },
  list_telegram_channels: {},
  get_telegram_members: {},
  list_posts: {},
  get_post: {},
  list_post_comments: {},
  create_post: {},
  update_post: {},
  submit_post: {},
  unpublish_post: {},
  return_post: {},
  retry_post: {},
  delete_post: {},
  repeat_post: {},
  list_contacts: {},
  get_contact: {},
  create_contact: {},
  update_contact: {},
  delete_contact: {},
  list_deals: {},
  get_deal: {},
  create_deal: {},
  update_deal: {},
  list_conversations: {},
  get_conversation: {},
  // A file of its own it puts into an issue first: until a message has it, an upload is in none of its projects.
  start_conversation: { without: ['attach'] },
  add_message: { without: ['attach'] },
  update_message: { without: ['attach'] },
  delete_message: {},
  update_conversation: {},
  delete_conversation: {},
};

// Name → { tool: as MCP lists it, command: what carries it out }.
const TOOLS = new Map();
const add = (name, tool, command) => TOOLS.set(name, { tool: mcp.describe(name, tool, command), command });
for (const [name, changed] of Object.entries(THEIRS)) {
  const tool = { ...mcp.TOOLS[name], ...changed };
  add(name, tool, COMMANDS[tool.command]);
}
for (const [name, tool] of Object.entries(OWN)) add(name, tool, tool.command);

module.exports = { TOOLS };
