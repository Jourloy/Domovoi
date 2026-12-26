// The engine of the cast of 00 (design-system/docs/design/00.md §20.17), without React and types. It is a port of
// frontend/packages/00/src/components/AtmosphereCast/engine.ts: change it there first. The attributes are those of props.ts, the
// colours and the look without WebGL are in cast.css. Only the pause and the theme are read the way this window keeps them.
const startCast = (() => {
  /** Side of a cell in px: the step of an edge, of the shadow and of a meeting of two colours. One canvas pixel is one cell. */
  const CELL = 4;
  /** Figures painted at once; the shader has a fixed place for them. */
  const MAX = 64;
  /** How far beyond the window the canvas reaches, so that a fast scroll does not show its edge. */
  const MARGIN = 280;
  const RINGS = 4;
  const NIGHTS = 4;
  const KINDS = ['paper', 'foil', 'ink', 'hole'];
  const COLORS = ['pink', 'yellow', 'green', 'blue', 'lilac'];
  const VERTEX = `#version 300 es
in vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }`;
  const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uOrigin, uMouse;
uniform float uHeight, uDrift;
uniform int uCount, uDark;
// The place on paper and the place on ink: the line and the ink, the paper, the ground.
uniform vec3 uInk[2], uPaper[2], uGround[2], uFoil[5];
// uBox: x y w h. uKind: radius, group, material (from + 4 to + 16 on ink), flags (1 sticky, 2 plain, 4 straight). uPour: x y of the source, share, reach.
uniform vec4 uBox[${MAX}], uKind[${MAX}], uPour[${MAX}], uRing[${RINGS}];
// Ink sections on screen: left, top, right, bottom.
uniform vec4 uNight[${NIGHTS}];
out vec4 o;
float bayer(vec2 c) {
	ivec2 i = ivec2(mod(c, 4.));
	int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
	return (float(m[i.y * 4 + i.x]) + .5) / 16.;
}
// Distance to a rounded box and the direction in which it grows.
vec3 box(vec2 p, vec4 b, float r) {
	r = min(r, min(b.z, b.w) * .5);
	vec2 c = p - b.xy - b.zw * .5, q = abs(c) - b.zw * .5 + r, side = vec2(c.x < 0. ? -1. : 1., c.y < 0. ? -1. : 1.);
	vec2 n = max(q.x, q.y) > 0. ? normalize(max(q, 0.) + 1e-5) : q.x > q.y ? vec2(1., 0.) : vec2(0., 1.);
	return vec3(length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r, n * side);
}
// Sides at an angle flow into each other; parallel ones stay straight unless the figure is sticky.
vec3 join(vec3 a, vec3 b, float goo, float bend, out float share) {
	float k = mix(44. * bend * (1. - abs(dot(a.yz, b.yz))) + .001, 52., goo);
	float h = max(k - abs(a.x - b.x), 0.) / k;
	vec2 n = mix(a.yz, b.yz, clamp(.5 + .5 * (a.x - b.x) / k, 0., 1.));
	// Materials always meet in cells, even where the shape stays straight.
	share = clamp(.5 + .5 * (a.x - b.x) / max(k, clamp(-min(a.x, b.x) * 1.2, 1., 28.)), 0., 1.);
	return vec3(min(a.x, b.x) - h * h * k * .25, normalize(n + 1e-5));
}
vec3 foil(vec2 q) {
	vec2 to = uMouse - q;
	vec2 s = q + to * exp(-dot(to, to) / 70000.) * .8;
	float t = s.y / 760. + uDrift + .62 * sin(s.x / 290. + 1.2 * sin(s.y / 210.) + uDrift * .7) + .3 * sin((s.x - s.y) / 340. - uDrift);
	for (int i = 0; i < ${RINGS}; i++) {
		float u = (length(q - uRing[i].xy) - uRing[i].z) / 46.;
		t += uRing[i].w * exp(-u * u);
	}
	t = mod(t, 5.);
	int i = int(t);
	return fract(t) > bayer(q / ${CELL}.) ? uFoil[(i + 1) % 5] : uFoil[i % 5];
}
vec3 paint(int kind, int dark, vec2 q) {
	return kind == 1 ? foil(q) : kind == 2 ? uInk[dark] : kind == 3 ? uGround[dark] : uPaper[dark];
}
void main() {
	vec2 cell = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y), q = cell * ${CELL}. + uOrigin;
	float dither = bayer(q / ${CELL}.), checker = mod(floor(q.x / ${CELL}.) + floor(q.y / ${CELL}.), 2.);
	vec4 c = vec4(0.);
	// The field shows through the bare ground only along the rings of a press: under a resting pointer it would hide the text.
	float glow = 0.;
	for (int i = 0; i < ${RINGS}; i++) {
		float u = (length(q - uRing[i].xy) - uRing[i].z) / 26.;
		glow = max(glow, .5 * uRing[i].w * exp(-u * u));
	}
	bool night = uDark == 1;
	for (int i = 0; i < ${NIGHTS}; i++) night = night || (all(greaterThan(q, uNight[i].xy)) && all(lessThan(q, uNight[i].zw)));
	if (glow > dither) c = vec4(foil(q) * (night ? .5 : 1.), 1.);
	vec3 d = vec3(1e4, 0., 1.), s = d;
	int pick = 0;
	for (int i = 0; i < uCount; i++) {
		vec4 k = uKind[i];
		vec3 b = box(q, uBox[i], k.x), z = box(q - 8., uBox[i], k.x);
		if (i > 0 && k.y == uKind[i - 1].y) {
			float goo = mod(k.w, 2.), bend = k.w < 4. ? 1. : 0., share;
			s = join(s, z, goo, bend, share);
			d = join(d, b, goo, bend, share);
			if (share > dither) pick = i;
		} else { d = b; s = z; pick = i; }
		if (i < uCount - 1 && uKind[i + 1].y == k.y) continue;
		vec4 p = uPour[pick];
		int m = int(uKind[pick].z), dark = m / 16;
		bool plain = mod(k.w, 4.) >= 2.;
		m = m % 16;
		if (d.x < 0.) {
			float front = p.z * 1.25 - length(q - p.xy) / p.w;
			int kind = front * 5. + .5 > dither ? m / 4 : m % 4;
			// On a dark ground only paper needs a line: the colour is its own edge.
			bool line = d.x > -${CELL}. && !plain && (dark == 0 || kind == 0);
			c = vec4(line ? uInk[dark] : paint(kind, dark, q), 1.);
		} else if (s.x < 0. && !plain && checker > .5)
			c = vec4(dark == 1 ? foil(q) * .62 : uInk[0], 1.);
	}
	o = c;
}`;
  const UNIFORMS = ['Origin', 'Mouse', 'Height', 'Drift', 'Dark', 'Count', 'Box', 'Kind', 'Pour', 'Ring', 'Night', 'Ink', 'Paper', 'Ground', 'Foil'];
  function prepare(gl) {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ]) {
      const shader = gl.createShader(type);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'a');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, `u${name}`)]));
  }
  /** Any CSS colour as three shares, as the browser itself paints it. */
  function colorReader() {
    const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const cache = new Map();
    return (style, name) => {
      const text = style.getPropertyValue(name);
      let color = cache.get(text);
      if (!color) {
        color = [1, 1, 1];
        if (pen) {
          pen.fillStyle = '#fff';
          pen.fillStyle = text;
          pen.fillRect(0, 0, 1, 1);
          color = [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v / 255);
        }
        cache.set(text, color);
      }
      return color;
    };
  }
  const numbers = (text) =>
    (text ?? '')
      .trim()
      .split(/\s+/)
      .map((v) => parseFloat(v) || 0);
  /** Paints the figures under the content of `root` until the returned function is called. Without WebGL 2 it changes nothing. */
  function startCast(root) {
    const layer = document.createElement('div');
    layer.className = 'cast-layer';
    layer.setAttribute('aria-hidden', 'true');
    const canvas = layer.appendChild(document.createElement('canvas'));
    const gl = canvas.getContext('webgl2');
    let at = gl ? prepare(gl) : undefined;
    if (!gl || !at) return;
    root.prepend(layer);
    root.setAttribute('data-a00-live', '');
    const readColor = colorReader();
    const figures = new Map();
    const mouse = { x: -9999, y: -9999, toX: -9999, toY: -9999 };
    const rings = [];
    const lost = new AbortController();
    let press;
    let frame = 0;
    let before = 0;
    let awake = 0;
    let drift = 0;
    let first = true;
    let coloured = false;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const running = () => !reduced.matches && !document.documentElement.hasAttribute('data-motion-paused');
    const snap = (v) => Math.round(v / CELL) * CELL;
    const wake = () => {
      frame ||= requestAnimationFrame(draw);
    };
    /** Brings every figure a step closer to its element. Returns the ones on screen and whether anything still moves. */
    const settle = (area, top, height, still, dt, time, night) => {
      const seen = new Set();
      const homes = new Map();
      const shown = [];
      let moving = false;
      for (const el of root.querySelectorAll('[data-a00-cast]')) {
        // A root inside this one (an example, an embedded widget) paints its own figures.
        if (el.closest('.cast') !== root) continue;
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (!rect.width || style.visibility === 'hidden') continue;
        const set = el.dataset;
        const key = set.a00CastName ?? el;
        const mode = set.a00CastMode ?? '';
        const material = set.a00CastNow ?? set.a00Cast ?? 'paper';
        const [t = 0, r = 0, b = 0, l = 0] = numbers(style.getPropertyValue('--cast-reach'));
        // Kept from the corner of the section: when a section above changes its height, figures move with their text.
        const section = el.closest('section, header, footer');
        const near = section && root.contains(section) ? section : root;
        const home = homes.get(near) ?? near.getBoundingClientRect();
        homes.set(near, home);
        const to = [rect.left - l - home.left, rect.top - t - home.top, rect.right + r - home.left, rect.bottom + b - home.top];
        seen.add(key);
        let figure = figures.get(key);
        if (!figure) {
          // A new figure unrolls from its top edge, so its text shows up line by line.
          const whole = first || still || mode.includes('rigid');
          figure = { now: whole ? [...to] : [to[0], to[1], to[2], to[1] + 8], speed: [0, 0, 0, 0], was: material, is: material, share: 1, x: 0.5, y: 0.5 };
          figures.set(key, figure);
        }
        const { now, speed } = figure;
        for (let i = 0; i < 4; i++) {
          if (still || mode.includes('rigid')) {
            now[i] = to[i];
            speed[i] = 0;
            continue;
          }
          for (let n = 0; n < 2; n++) {
            speed[i] += ((to[i] - now[i]) * 210 - speed[i] * 21) * (dt / 2);
            now[i] += speed[i] * (dt / 2);
          }
          if (Math.abs(to[i] - now[i]) < 0.4 && Math.abs(speed[i]) < 4) {
            now[i] = to[i];
            speed[i] = 0;
          } else moving = true;
        }
        const aim = Number(set.a00CastShare ?? 1);
        if (figure.is !== material) {
          figure.was = figure.share < 0.5 ? figure.was : figure.is;
          figure.is = material;
          figure.share = still ? aim : 0;
          const pressed = press && time - press.time < 500 && press.x > rect.left - 60 && press.x < rect.right + 60 && press.y > rect.top - 60 && press.y < rect.bottom + 60;
          if (pressed) {
            figure.x = (press.x - rect.left) / rect.width;
            figure.y = (press.y - rect.top) / rect.height;
          } else [figure.x = 0.1, figure.y = 0.5] = numbers(set.a00CastFrom ?? '.1 .5');
        }
        if (figure.share !== aim) {
          figure.share = still ? aim : figure.share < aim ? Math.min(aim, figure.share + dt * 1.9) : Math.max(aim, figure.share - dt * 1.9);
          moving = true;
        }
        const x0 = snap(now[0] + home.left - area.left);
        const y0 = snap(now[1] + home.top - area.top);
        const w = snap(now[2] + home.left - area.left) - x0;
        const h = snap(now[3] + home.top - area.top) - y0;
        if (y0 + h < top || y0 > top + height || x0 + w < -20 || x0 > area.width + 20 || w < CELL || h < CELL) continue;
        const fx = figure.x * w;
        const fy = figure.y * h;
        const onInk = night || !!el.closest('[data-a00-surface="ink"]');
        shown.push({
          box: [x0, y0, w, h],
          pour: [x0 + fx, y0 + fy, figure.share >= 1 ? 9 : figure.share, Math.hypot(Math.max(fx, w - fx), Math.max(fy, h - fy)) + 1],
          group: set.a00CastGroup ?? key,
          radius: Number(set.a00CastRadius ?? 24),
          kind: KINDS.indexOf(figure.was) + 4 * KINDS.indexOf(figure.is) + (onInk ? 16 : 0),
          flags: (mode.includes('sticky') ? 1 : 0) + (mode.includes('plain') ? 2 : 0) + (mode.includes('straight') ? 4 : 0),
        });
      }
      for (const key of figures.keys()) if (!seen.has(key)) figures.delete(key);
      // Groups are painted in the order of the document, so what lies inside comes on top.
      const order = new Map();
      for (const { group } of shown) if (!order.has(group)) order.set(group, order.size);
      const sorted = shown.map((s) => ({ ...s, id: order.get(s.group) })).sort((a, b) => a.id - b.id);
      return { shown: sorted.slice(0, MAX), moving };
    };
    function draw(time) {
      frame = 0;
      if (!gl || !at || gl.isContextLost()) return;
      const area = root.getBoundingClientRect();
      if (area.bottom < -MARGIN || area.top > innerHeight + MARGIN || !area.width) {
        coloured = false;
        return;
      }
      const still = !running();
      const dt = Math.min(0.05, before ? (time - before) / 1000 : 0.016);
      before = time;
      const cols = Math.ceil(area.width / CELL);
      const rows = Math.ceil(Math.min(innerHeight + MARGIN * 2, area.height) / CELL);
      const height = rows * CELL;
      const top = Math.floor(Math.max(0, Math.min(-area.top - MARGIN, area.height - height)) / CELL) * CELL;
      const style = getComputedStyle(root);
      const ground = readColor(style, '--cast-ground');
      const night = 0.3 * ground[0] + 0.6 * ground[1] + 0.1 * ground[2] < 0.4;
      const { shown, moving: unsettled } = settle(area, top, height, still, dt, time, night);
      let moving = unsettled || time < awake;
      first = false;
      coloured = shown.length > 0;
      const reach = (now, to) => (still || Math.abs(to - now) < 0.4 ? to : now + (to - now) * 0.2);
      mouse.x = reach(mouse.x, mouse.toX);
      mouse.y = reach(mouse.y, mouse.toY);
      if (mouse.x !== mouse.toX || mouse.y !== mouse.toY) moving = true;
      for (const ring of rings) ring.age += dt;
      while (rings[0] && (still || rings[0].age > 1.6)) rings.shift();
      if (rings.length) moving = true;
      if (canvas.width !== cols || canvas.height !== rows) {
        Object.assign(canvas, { width: cols, height: rows });
        Object.assign(canvas.style, { width: `${cols * CELL}px`, height: `${height}px` });
      }
      canvas.style.top = `${top}px`;
      // The place on paper and the place on ink. A dark page has only the second one.
      const inked = night ? [] : [...root.querySelectorAll('[data-a00-surface="ink"]')];
      const nights = inked.map((el) => el.getBoundingClientRect()).filter((rect) => rect.bottom > 0 && rect.top < innerHeight);
      const places = [style, inked[0] ? getComputedStyle(inked[0]) : style];
      const both = (name) => places.flatMap((place) => readColor(place, name));
      gl.viewport(0, 0, cols, rows);
      gl.uniform3fv(at.Ink, both('--cast-ink'));
      gl.uniform3fv(at.Ground, both('--cast-ground'));
      gl.uniform3fv(
        at.Paper,
        places.flatMap((place) => readColor(place, '--a00-sheet')),
      );
      gl.uniform3fv(
        at.Foil,
        COLORS.flatMap((name) => readColor(style, `--a00-foil-${name}`)),
      );
      gl.uniform2f(at.Origin, 0, top);
      gl.uniform2f(at.Mouse, mouse.x - area.left, mouse.y - area.top);
      gl.uniform1f(at.Height, rows);
      gl.uniform1f(at.Drift, drift - (still ? 0 : area.top / 1500));
      gl.uniform1i(at.Dark, night ? 1 : 0);
      gl.uniform1i(at.Count, shown.length);
      gl.uniform4fv(
        at.Ring,
        Array.from({ length: RINGS }, (_, i) => rings[i]).flatMap((ring) =>
          ring ? [ring.x, ring.y, 620 * (1 - Math.exp(-ring.age * 1.7)), Math.exp(-ring.age * 2.4)] : [0, 0, -9999, 0],
        ),
      );
      gl.uniform4fv(
        at.Night,
        Array.from({ length: NIGHTS }, (_, i) => nights[i]).flatMap((rect) =>
          rect ? [rect.left - area.left, rect.top - area.top, rect.right - area.left, rect.bottom - area.top] : [0, 0, 0, 0],
        ),
      );
      if (shown.length) {
        gl.uniform4fv(
          at.Box,
          shown.flatMap((s) => s.box),
        );
        gl.uniform4fv(
          at.Kind,
          shown.flatMap((s) => [s.radius, s.id, s.kind, s.flags]),
        );
        gl.uniform4fv(
          at.Pour,
          shown.flatMap((s) => s.pour),
        );
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (moving) wake();
      else before = 0;
    }
    const changes = new MutationObserver((list) => {
      if (list.some((change) => !layer.contains(change.target))) wake();
    });
    changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
    // The pause is an attribute of the page; the theme and reduced motion come from the system.
    const pause = new MutationObserver(wake);
    pause.observe(document.documentElement, { attributes: true });
    const size = new ResizeObserver(wake);
    size.observe(root);
    const on = (target, name, act, capture = false) => target.addEventListener(name, act, { passive: true, capture, signal: lost.signal });
    on(window, 'scroll', wake, true);
    on(window, 'resize', wake);
    on(reduced, 'change', wake);
    on(matchMedia('(prefers-color-scheme: dark)'), 'change', wake);
    // A figure follows its element through a CSS transition or an entrance, whose steps no observer reports.
    const follow = () => {
      awake = performance.now() + 1200;
      wake();
    };
    on(document, 'transitionrun', follow);
    on(document, 'animationstart', follow);
    on(window, 'pointermove', (event) => {
      if (event.pointerType !== 'mouse' || !running()) return;
      if (mouse.toX === -9999) Object.assign(mouse, { x: event.clientX, y: event.clientY });
      Object.assign(mouse, { toX: event.clientX, toY: event.clientY });
      wake();
    });
    on(document.documentElement, 'pointerleave', () => {
      Object.assign(mouse, { x: -9999, y: -9999, toX: -9999, toY: -9999 });
      wake();
    });
    on(
      window,
      'pointerdown',
      (event) => {
        press = { x: event.clientX, y: event.clientY, time: performance.now() };
        if (!running() || !root.contains(event.target)) return;
        const area = root.getBoundingClientRect();
        if (rings.length === RINGS) rings.shift();
        rings.push({ x: event.clientX - area.left, y: event.clientY - area.top, age: 0 });
        wake();
      },
      true,
    );
    const figureOf = (target) => target?.closest('[data-a00-cast-hover]') ?? undefined;
    const enter = (event) => {
      const el = figureOf(event.target);
      if (!el || el === figureOf(event.relatedTarget)) return;
      if ('pointerType' in event) {
        if (event.pointerType !== 'mouse') return;
        press = { x: event.clientX, y: event.clientY, time: performance.now() };
      }
      el.setAttribute('data-a00-cast-now', el.dataset.a00CastHover);
    };
    const leave = (event) => {
      const el = figureOf(event.target);
      if (el && el !== figureOf(event.relatedTarget)) el.removeAttribute('data-a00-cast-now');
    };
    on(root, 'pointerover', enter);
    on(root, 'focusin', enter);
    on(root, 'pointerout', leave);
    on(root, 'focusout', leave);
    // The field drifts eight times a second, like an old animation, and only while something of it is on screen.
    const tick = setInterval(() => {
      if (!coloured || document.hidden || !running()) return;
      drift += 0.009;
      wake();
    }, 125);
    // A browser may take the context away; the plain look stands in until it gives it back.
    on(canvas, 'webglcontextrestored', () => {
      at = prepare(gl);
      if (at) root.setAttribute('data-a00-live', '');
      wake();
    });
    canvas.addEventListener(
      'webglcontextlost',
      (event) => {
        event.preventDefault();
        root.removeAttribute('data-a00-live');
      },
      { signal: lost.signal },
    );
    document.fonts.ready.then(() => !lost.signal.aborted && wake());
    wake();
    return () => {
      lost.abort();
      cancelAnimationFrame(frame);
      clearInterval(tick);
      changes.disconnect();
      pause.disconnect();
      size.disconnect();
      layer.remove();
      root.removeAttribute('data-a00-live');
      for (const el of root.querySelectorAll('[data-a00-cast-now]')) el.removeAttribute('data-a00-cast-now');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }
  return startCast;
})();
