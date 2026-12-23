// Dev builds only: stands in for an agent CLI in mock mode. Reads the prompt from stdin, "works" for a while
// and prints Claude-style stream-json events.
const STEPS = [
  ['text', 'Reading {id} and the project notes'],
  ['tool', 'Read', 'CLAUDE.md'],
  ['tool', 'Bash', 'git status'],
  ['tool', 'Grep', 'TODO'],
  ['text', 'The change belongs in the request handler'],
  ['tool', 'Edit', 'src/handler.js'],
  ['tool', 'Bash', 'npm test'],
  ['text', 'Tests pass, reporting back in Domovoi'],
  ['tool', 'Bash', 'domovoi comment {id}'],
];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

let prompt = '';
process.stdin.on('data', (chunk) => (prompt += chunk));
process.stdin.on('end', async () => {
  const id = prompt.match(/\b[A-Z]+-\d+\b/)?.[0] ?? 'the issue';
  const tokens = 20000 + Math.round(Math.random() * 200000);
  for (const [step, [type, a, b]] of STEPS.entries()) {
    await wait(1000 + Math.random() * 2000);
    const block = type === 'text' ? { type: 'text', text: a.replace('{id}', id) } : { type: 'tool_use', name: a, input: { description: b.replace('{id}', id) } };
    emit({ type: 'assistant', message: { id: `msg_${step}`, content: [block], usage: { input_tokens: Math.round(tokens / STEPS.length) } } });
  }
  const ok = Math.random() > 0.15;
  emit({ type: 'result', is_error: !ok, usage: { output_tokens: Math.round(tokens / 10) } });
  process.exitCode = ok ? 0 : 1;
});
