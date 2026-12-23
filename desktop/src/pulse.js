// The load of this computer through the day, for the chart on the site's page "Now" (docs/api.md, "Load over a day"):
// a point a minute, sent by five. Without a connection the points of a day wait here.
const SAMPLE_MS = 60_000;
const BATCH = 5;
const KEPT = 1440;

function point(load, heavy, now = Date.now()) {
  const percent = (value) => Math.min(100, Math.max(0, Math.round(value)));
  return {
    at: new Date(Math.floor(now / 60_000) * 60_000).toISOString(),
    cpu: percent(load.cpu.percent),
    memory: percent((load.memory.used / load.memory.total) * 100),
    gpu: load.gpu ? percent(load.gpu.percent) : null,
    programs: heavy.running.slice(0, 20).map((e) => ({ job: e.run, program: [...e.program].slice(0, 80).join('') })),
  };
}

// Returns what to call each minute.
function recorder(runner, load) {
  let home = ''; // the workspace the points belong to
  let points = [];
  return async () => {
    const { site } = runner;
    if (!site) return;
    if (home !== runner.state.site) [home, points] = [runner.state.site, []];
    points = [...points, point(await load(), runner.heavy.snapshot())].slice(-KEPT);
    if (points.length < BATCH) return;
    const sent = points;
    try {
      await site.pulse(sent);
      points = points.filter((p) => !sent.includes(p));
    } catch {
      // They go with the next one.
    }
  };
}

const start = (runner, load) => setInterval(recorder(runner, load), SAMPLE_MS).unref();

module.exports = { point, recorder, start };
