import {isAtmosphereMotionPaused, prefersReducedMotion} from "../../motion-gate";

/*
 * Every [data-a00-drop] in a [data-a00-drops] box is a drop of the same liquid. The browser lays the elements out as usual;
 * springs carry the drops to their places, and close neighbours run together. The text is never drawn here: an element only
 * gets `translate`, so that it rides on its drop.
 */

/** Room above and below the viewport, so that a fast scroll does not outrun the canvas. */
const MARGIN = 110;
/** Drops in one group, the pointer included. The rest keep the plain surface of the stylesheet. */
const MAX = 32;
const STOPS = 8;

type Four = [number, number, number, number];
type Spring = {at: Four; v: Four};
type Drop = {spring?: Spring; moved: [number, number]; hidden: boolean};
type Shape = {box: Four; color: number[]; radius: number};
type Pool = {shapes: Shape[]; reach: number; dark: boolean};

const VERTEX = `#version 300 es
uniform vec4 uQuad; uniform vec2 uRes;
void main(){ vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1); vec2 p=(uQuad.xy+c*uQuad.zw)/uRes*2.-1.; gl_Position=vec4(p.x,-p.y,0.,1.); }`;

const HEAD = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uDpr,uTop,uTime; out vec4 o;
float bayer(vec2 c){ ivec2 i=ivec2(c)&3; int m[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); return (float(m[i.y*4+i.x])+.5)/16.; }
vec2 here(){ return vec2(gl_FragCoord.x/uDpr,uRes.y-gl_FragCoord.y/uDpr); }`;

const SKY = `${HEAD}
uniform vec4 uStop[${STOPS}];
void main(){
	vec2 p=here(); p.y+=uTop; vec2 c=floor(p/4.); float y=(c.y+.5)*4.; vec3 col=uStop[0].rgb;
	for(int i=1;i<${STOPS};i++) if(uStop[i].a>uStop[i-1].a){
		float t=clamp((y-uStop[i-1].a)/(uStop[i].a-uStop[i-1].a),0.,1.);
		t=smoothstep(.12,.88,t); t=floor(t*7.+bayer(c))/7.;
		col=mix(col,uStop[i].rgb,t);
	}
	o=vec4(col,1);
}`;

const LIQUID = `${HEAD}
uniform vec4 uBox[${MAX}],uInk[${MAX}]; uniform int uCount; uniform float uReach,uDark;
float sd(vec2 p,vec4 b,float r){ vec2 h=b.zw*.5; r=min(r,min(h.x,h.y)); vec2 e=abs(p-b.xy-h)-h+r; return length(max(e,0.))+min(max(e.x,e.y),0.)-r; }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
void main(){
	vec2 p=here(), w=p+vec2(0,uTop);
	vec2 wave=vec2(sin(w.y*.021+uTime*1.1),cos(w.x*.017+uTime*.9))*1.6;
	float d=1e4,s=1e4,d1=1e4,d2=1e4; vec3 c1=vec3(1),c2=vec3(1);
	vec2 cell=floor(w/3.), q=(cell+.5)*3.-vec2(0,uTop)-vec2(9,11);
	for(int i=0;i<uCount;i++){
		float a=sd(p+wave,uBox[i],uInk[i].a);
		d=smin(d,a,uReach);
		s=smin(s,sd(q+wave,uBox[i],uInk[i].a),uReach);
		if(a<d1){ d2=d1; c2=c1; d1=a; c1=uInk[i].rgb; } else if(a<d2){ d2=a; c2=uInk[i].rgb; }
	}
	float mixed=.5*(1.-smoothstep(0.,uReach*.9,d2-d1));
	vec3 col=mixed>bayer(cell)?c2:c1;
	vec2 n=normalize(vec2(dFdx(d),-dFdy(d))+1e-5);
	float aa=clamp(.5-d*uDpr,0.,1.), deep=-d;
	float lit=dot(n,normalize(vec2(-.5,-.85)));
	float rim=exp(-max(deep-2.,0.)/7.);
	col=mix(col,vec3(1),rim*max(lit,0.)*.85);
	col*=1.-rim*max(-lit,0.)*.2;
	col=mix(col,vec3(1),smoothstep(2.2,0.,abs(deep-8.))*smoothstep(.72,.98,lit)*.9);
	col=mix(vec3(.1,.1,.14),col,smoothstep(1.2,2.2,deep));
	float shade=step(s,0.)*step(bayer(cell),.55)*mix(1.,.75,uDark);
	o=vec4(mix(vec3(.09,.09,.13),col,aa),max(aa,shade));
	if(o.a<.004) discard;
}`;

function program(gl: WebGL2RenderingContext, fragment: string) {
	const made = gl.createProgram();
	for (const [type, text] of [
		[gl.VERTEX_SHADER, VERTEX],
		[gl.FRAGMENT_SHADER, fragment],
	] as const) {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, text);
		gl.compileShader(shader);
		gl.attachShader(made, shader);
	}
	gl.linkProgram(made);
	if (!gl.getProgramParameter(made, gl.LINK_STATUS)) return null;
	const cache = new Map<string, WebGLUniformLocation | null>();
	const at = (name: string) => {
		if (!cache.has(name)) cache.set(name, gl.getUniformLocation(made, name));
		return cache.get(name)!;
	};
	return {made, at};
}

/** Any CSS colour as three channels from 0 to 1. The tokens are read from the page, so themes and product overrides work. */
function colorReader() {
	const pen = document.createElement("canvas").getContext("2d", {willReadFrequently: true});
	const cache = new Map<string, number[]>();
	return (style: CSSStyleDeclaration, name: string) => {
		const text = style.getPropertyValue(name).trim();
		let color = cache.get(text);
		if (!color) {
			color = [1, 1, 1];
			if (pen) {
				pen.fillStyle = "#fff";
				pen.fillStyle = text;
				pen.fillRect(0, 0, 1, 1);
				color = [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(v => v / 255);
			}
			cache.set(text, color);
		}
		return color;
	};
}

function pull(s: Spring, goal: Four, dt: number, stiff: number, damp: number) {
	for (let i = 0; i < 4; i++) {
		s.v[i]! += ((goal[i]! - s.at[i]!) * stiff - s.v[i]! * damp) * dt;
		s.at[i]! += s.v[i]! * dt;
	}
}

/** Paints the liquid under `root` until the returned function is called. Without WebGL 2 it changes nothing. */
export function startMerge(root: HTMLElement): (() => void) | undefined {
	const canvas = document.createElement("canvas");
	canvas.setAttribute("aria-hidden", "true");
	const gl = canvas.getContext("webgl2", {antialias: false, alpha: false});
	if (!gl) return;
	const sky = program(gl, SKY);
	const liquid = program(gl, LIQUID);
	if (!sky || !liquid) return;
	root.prepend(canvas);
	root.setAttribute("data-a00-live", "");

	const readColor = colorReader();
	const drops = new Map<HTMLElement, Drop>();
	const met = new WeakSet<Element>();
	const finger: {goal?: [number, number]; spring?: Spring} = {};
	let frame = 0;
	let before = 0;
	let clock = 0;
	let painted = "";

	/** Settles the drops of one group and returns what to paint. Reads the whole group first, writes after. */
	const settle = (box: HTMLElement, still: boolean, dt: number, x0: number, y0: number): Shape[] => {
		const known = met.has(box);
		met.add(box);
		const found = [...box.querySelectorAll<HTMLElement>("[data-a00-drop]")].slice(0, MAX - 1).map(el => {
			const style = getComputedStyle(el);
			return {
				el,
				rect: el.getBoundingClientRect(),
				gone: style.visibility === "hidden",
				radius: parseFloat(style.borderTopLeftRadius) || 0,
				color: readColor(style, "--merge-drop"),
				move: el.dataset.a00DropMove,
			};
		});
		const base = box.getBoundingClientRect();
		const shapes: Shape[] = [];
		for (const {el, rect, gone, radius, color, move} of found) {
			let drop = drops.get(el);
			if (!drop) {
				drop = {moved: [0, 0], hidden: known};
				drops.set(el, drop);
				el.setAttribute("data-a00-liquid", "");
			}
			if (!rect.width || gone) {
				drop.hidden = true;
				continue;
			}
			// Springs live in the box of the group, so scrolling does not shake them.
			const goal: Four = [rect.left - drop.moved[0] - base.left, rect.top - drop.moved[1] - base.top, rect.width, rect.height];
			// A drop that appears in a group on screen grows from its middle.
			if (!drop.spring || drop.hidden)
				drop.spring = {
					at: drop.hidden ? [goal[0] + goal[2] / 2, goal[1] + goal[3] / 2, 0, 0] : [...goal],
					v: [0, 0, 0, 0],
				};
			drop.hidden = false;
			if (still || move === "rigid") drop.spring = {at: [...goal], v: [0, 0, 0, 0]};
			else for (let k = 0; k < 2; k++) pull(drop.spring, goal, dt / 2, move === "held" ? 700 : 150, move === "held" ? 34 : 15);
			const [x, y, w, h] = drop.spring.at;
			const moved: [number, number] = [x + w / 2 - goal[0] - goal[2] / 2, y + h / 2 - goal[1] - goal[3] / 2];
			if (Math.hypot(...moved) < 0.2) moved[0] = moved[1] = 0;
			if (moved[0] !== drop.moved[0] || moved[1] !== drop.moved[1]) {
				el.style.translate = moved[0] || moved[1] ? `${moved[0]}px ${moved[1]}px` : "";
				drop.moved = moved;
			}
			if (w > 2 && h > 2) shapes.push({box: [x + base.left - x0, y + base.top - y0, w, h], color, radius});
		}
		return shapes;
	};

	const draw = (now: number) => {
		frame = requestAnimationFrame(draw);
		const dt = Math.min(1 / 30, (now - before) / 1000);
		before = now;
		const area = root.getBoundingClientRect();
		const view = innerHeight;
		if (area.bottom < 0 || area.top > view || !area.width) return;
		const still = prefersReducedMotion() || isAtmosphereMotionPaused(root);
		if (!still) clock = (clock + dt) % 1000;

		const height = Math.min(view + MARGIN * 2, area.height);
		const top = Math.max(0, Math.min(-area.top - MARGIN, area.height - height));
		const x0 = area.left;
		const y0 = area.top + top;

		const stops = [...root.querySelectorAll<HTMLElement>("[data-a00-sky]")].map(el => {
			const rect = el.getBoundingClientRect();
			return [...readColor(getComputedStyle(el), "--merge-sky"), rect.top - area.top + Number(el.dataset.a00SkyAt ?? 0.5) * rect.height];
		});
		if (!stops.length) stops.push([...readColor(getComputedStyle(root), "--a00-ground"), 0]);
		let first = 0;
		while (first < stops.length - 2 && stops[first + 1]![3]! < top) first++;
		const near = stops.slice(first, first + STOPS);
		while (near.length < STOPS) near.push(near[near.length - 1]!);

		const pools: Pool[] = [];
		for (const box of root.querySelectorAll<HTMLElement>("[data-a00-drops]")) {
			const rect = box.getBoundingClientRect();
			if (rect.bottom < -MARGIN - 200 || rect.top > view + MARGIN + 200) continue;
			const shapes = settle(box, still, dt, x0, y0);
			if (shapes.length)
				pools.push({
					shapes,
					reach: Number(box.dataset.a00Drops) || 40,
					dark: !!box.closest('[data-a00-sky="night"], [data-a00-sky="deep"]'),
				});
		}
		for (const el of drops.keys()) if (!el.isConnected) drops.delete(el);

		// Standing still, the picture changes only with the page.
		const dpr = Math.min(devicePixelRatio || 1, 1.6);
		const key = still ? JSON.stringify([area.width, height, top, dpr, near, pools]) : "";
		if (still && key === painted) return;
		painted = key;

		// The mouse is a drop too: it sticks to whatever it touches and lies alone everywhere else.
		if (finger.goal && !still) {
			const goal: Four = [finger.goal[0], finger.goal[1], 0, 0];
			finger.spring ??= {at: [...goal], v: [0, 0, 0, 0]};
			pull(finger.spring, goal, dt, 420, 34);
			const x = finger.spring.at[0] - x0;
			const y = finger.spring.at[1] - y0;
			const color = readColor(getComputedStyle(root), "--a00-sticker");
			const mouse: Shape = {box: [x - 13, y - 13, 26, 26], color, radius: 13};
			const close = pools.filter(({shapes}) =>
				shapes.some(({box: [l, t, w, h]}) => x > l - 70 && x < l + w + 70 && y > t - 70 && y < t + h + 70)
			);
			for (const {shapes} of close) shapes.push(mouse);
			if (!close.length) pools.push({shapes: [mouse], reach: 40, dark: false});
		}

		const width = Math.round(area.width * dpr);
		const tall = Math.round(height * dpr);
		if (canvas.width !== width || canvas.height !== tall) {
			canvas.width = width;
			canvas.height = tall;
			canvas.style.height = `${height}px`;
		}
		canvas.style.transform = `translateY(${top}px)`;
		gl.viewport(0, 0, width, tall);
		const use = (p: NonNullable<ReturnType<typeof program>>) => {
			gl.useProgram(p.made);
			gl.uniform2f(p.at("uRes"), area.width, height);
			gl.uniform1f(p.at("uDpr"), dpr);
			gl.uniform1f(p.at("uTop"), top);
			gl.uniform1f(p.at("uTime"), clock);
			return p.at;
		};
		gl.disable(gl.BLEND);
		let at = use(sky);
		gl.uniform4fv(at("uStop"), near.flat());
		gl.uniform4f(at("uQuad"), 0, 0, area.width, height);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

		gl.enable(gl.BLEND);
		gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
		at = use(liquid);
		for (const {shapes, reach, dark} of pools) {
			gl.uniform4fv(at("uBox"), shapes.flatMap(s => s.box));
			gl.uniform4fv(at("uInk"), shapes.flatMap(s => [...s.color, s.radius]));
			gl.uniform1i(at("uCount"), shapes.length);
			gl.uniform1f(at("uReach"), reach);
			gl.uniform1f(at("uDark"), dark ? 1 : 0);
			const l = Math.min(...shapes.map(s => s.box[0])) - 40;
			const t = Math.min(...shapes.map(s => s.box[1])) - 40;
			const r = Math.max(...shapes.map(s => s.box[0] + s.box[2])) + 50;
			const b = Math.max(...shapes.map(s => s.box[1] + s.box[3])) + 50;
			gl.uniform4f(at("uQuad"), l, t, r - l, b - t);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		}
	};

	const point = (event: PointerEvent) => {
		if (event.pointerType === "mouse") finger.goal = [event.clientX, event.clientY];
	};
	const leave = () => {
		finger.goal = finger.spring = undefined;
	};
	const stop = () => {
		cancelAnimationFrame(frame);
		removeEventListener("pointermove", point);
		document.documentElement.removeEventListener("pointerleave", leave);
		canvas.removeEventListener("webglcontextlost", stop);
		canvas.remove();
		root.removeAttribute("data-a00-live");
		for (const el of drops.keys()) {
			el.removeAttribute("data-a00-liquid");
			el.style.translate = "";
		}
		drops.clear();
		gl.getExtension("WEBGL_lose_context")?.loseContext();
	};
	addEventListener("pointermove", point, {passive: true});
	document.documentElement.addEventListener("pointerleave", leave);
	canvas.addEventListener("webglcontextlost", stop);
	frame = requestAnimationFrame(draw);
	return stop;
}
