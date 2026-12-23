// Each entry goes through the normal scheduler and daily limits. Only the tray sees unfinished scores.
const { randomUUID } = require('crypto');

const checks = { model: ['model_check'], video: ['brief_review', 'video_check'], build: ['review'] };
const checksStage = (kind, stage) => Boolean(checks[kind]?.includes(stage));
// The review step that takes an ordinary task in its status; the site moves it on by the project's bar.
const reviewStep = (path, issue) => (issue.kind === 'task' && !issue.evaluateProject
  ? (path ?? []).find((x) => x.kind === 'review' && x.agent && x.from === issue.state.name)
  : undefined);

function jobs(rounds, item, agent, criteria) {
  const { identifier: id, updatedAt, title, url, stageAt, runsOn } = item;
  const kind = item.evaluateProject ? 'project' : item.review ? 'review' : item.kind === 'video' && item.stage === 'video_check' ? 'video_check' : item.kind;
  // The evaluator chooses its criteria first. A whole project goes by the fixed ones, so its assessments can be compared;
  // an older API has none, and the owner's own focus needs its own.
  const planned = kind === 'review' || (kind === 'project' && (item.focused || !criteria?.project?.length));
  const project = item.project.name;
  let round = rounds[id];
  if (!round || round.kind !== kind || round.updatedAt !== updatedAt || round.agent !== agent || round.runsOn !== runsOn || round.project !== project) {
    if (!planned && !criteria?.[kind]?.length) throw new Error('Update the Domovoi API to get evaluation criteria.');
    const list = planned ? null : criteria[kind];
    round = rounds[id] = { key: randomUUID(), kind, updatedAt, agent, runsOn, project, list, scores: [] };
  }
  const command = kind === 'project' || kind === 'review' ? 'issue' : item.kind;
  const make = (criterion, index) => ({
    id: `${id}#e${index + 1}`, title: `${title} · ${criterion?.name ?? 'Evaluation criteria'}`, url, project, agent, runsOn,
    kind: 'evaluation', staged: checks[command] ? command : undefined, stageAt, apart: round.key, index,
    template: criterion ? 'evaluate' : 'evaluate-plan',
    vars: { id, project, title, command, focus: kind === 'project' ? command : kind, name: criterion?.name, check: criterion?.check },
  });
  if (!round.list) return [make(null, -1)];
  return round.list.flatMap((criterion, index) => round.scores[index] ? [] : [make(criterion, index)]);
}

function field(value, limit) {
  return typeof value === 'string' && value.trim() && [...value].length <= limit;
}

function record(round, job, answer) {
  if (round?.key !== job.apart) return; // changed or withdrawn while the CLI ran
  let value;
  try {
    value = JSON.parse(answer.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  } catch {
    throw new Error('Expected one JSON answer from the evaluator.');
  }
  if (job.index === -1) {
    if (!Array.isArray(value) || value.length < 3 || value.length > 8 ||
        !value.every((c) => field(c?.name, 80) && field(c.check, 500)) ||
        new Set(value.map((c) => c.name.trim().toLowerCase())).size !== value.length) {
      throw new Error('Expected 3–8 distinct project criteria with a name and a check.');
    }
    round.list = value.map(({ name, check }) => ({ name: name.trim(), check: check.trim() }));
    return;
  }
  if (!Number.isInteger(value?.score) || value.score < 0 || value.score > 10 || !field(value.reason, 500)) {
    throw new Error('Expected an integer score from 0 to 10 and a short reason.');
  }
  round.scores[job.index] = { name: round.list[job.index].name, score: value.score, reason: value.reason.trim() };
}

const complete = (round) => round.list?.every((_, i) => round.scores[i]);
module.exports = { checksStage, reviewStep, jobs, record, complete };
