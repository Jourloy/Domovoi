// The agents as one pixel ghost (00.md §9.1): the same shape and face, only the colours differ. 1, 2 and 3 are the
// head, which is the body's colour for everyone but Antigravity.
// The site draws the same grids: frontend/components/agent-mark.tsx.
const GHOST_SMALL = [
  '................',
  '......2222......',
  '....11222233....',
  '...1112222333...',
  '..111122223333..',
  '..111122223333..',
  '.111wwbbbbww333.',
  '.111wkbbbbkw333.',
  '.bbbwwbbbbwwbbb.',
  '.bbbbbwbbwbbbbb.',
  '.bbbbbbwwbbbbbb.',
  '.bbbbbbbbbbbbbb.',
  '.bbbbbbbbbbbbbb.',
  '.bbbbb....bbbbb.',
  '..bbb......bbb..',
  '................',
];
// The portrait is 32 × 32: this ghost starts at row 4, its eyes are drawn over it. It is still: the cards are redrawn too often.
const GHOST = [
  '..............2222..............',
  '...........1122222233...........',
  '..........111222222333..........',
  '.........11112222223333.........',
  '........1111122222233333........',
  '.......111111222222333333.......',
  '.......111111222222333333.......',
  '.......111111bbbbbb333333.......',
  '......11111bbbbbbbbbb33333......',
  '......1111bbbbbbbbbbbb3333......',
  '......11bbbbbbbbbbbbbbbb33......',
  '......bbbbbbbbbbbbbbbbbbbb......',
  '......bbbbbbbbbbbbbbbbbbbb......',
  '......bbbbbbbbwbbwbbbbbbbb......',
  '......bccbbbbbbwwbbbbbbccb......',
  '......bbbbbbbbbbbbbbbbbbbb......',
  '......bbbbbbbbbbbbbbbbbbbb......',
  '......bbbbbbbbb..bbbbbbbbb......',
  '......bbbbbbb......bbbbbbb......',
  '......bbbbbb........bbbbbb......',
  '.......bbb............bbb.......',
];
const GHOST_EYES = ['.www......www.', 'wwwww....wwwww', 'wwkkw....wkkww', 'wwkkw....wkkww', '.www......www.'];
// The width of each row of the round backdrop; the lower half mirrors these.
const BACKDROP = [8, 14, 16, 20, 22, 24, 26, 26, 28, 30, 30, 30, 32, 32, 32, 32];
const MARKS = {
  claude: { b: '#d97757', 1: '#d97757', 2: '#d97757', 3: '#d97757', w: '#ffffff', k: '#3b1a10', c: '#f6c3b0', s: '#eebfac', d: '#f8e2d8' },
  codex: { b: '#6672fb', 1: '#6672fb', 2: '#6672fb', 3: '#6672fb', w: '#ffffff', k: '#17135e', c: '#b9bbff', s: '#c3c6ff', d: '#e4e5ff' },
  antigravity: { b: '#3186ff', 1: '#00b95c', 2: '#fbbc04', 3: '#fc413d', w: '#ffffff', k: '#10264d', c: '#a9ceff', s: '#b4d2fb', d: '#e0edff' },
};

// 16 is the ghost alone, 32 is its portrait.
function agentMark(id, size = 16) {
  const colors = MARKS[id];
  if (!colors) return '';
  const rect = (x, y, width, color) => `<rect x="${x}" y="${y}" width="${width}" height="1" fill="${color}"/>`;
  const cells = (rows, x = 0, y = 0) => rows.flatMap((row, i) => [...row.matchAll(/([^.])\1*/g)].map((run) => rect(x + run.index, y + i, run[0].length, colors[run[1]])));
  const art =
    size === 16
      ? cells(GHOST_SMALL)
      : [...[...BACKDROP, ...BACKDROP.toReversed()].map((width, y) => rect(16 - width / 2, y, width, colors.d)), rect(11, 28, 10, colors.s), ...cells(GHOST, 0, 4), ...cells(GHOST_EYES, 9, 12)];
  return `<svg class="agent-mark" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true">${art.join('')}</svg>`;
}
